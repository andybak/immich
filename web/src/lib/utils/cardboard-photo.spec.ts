import { loadCardboardPhoto, parseCardboardPhoto } from '#lib/utils/cardboard-photo.ts';

/* eslint-disable unicorn/prefer-https */

const GUID = '0123456789ABCDEF0123456789ABCDEF';

const toBytes = (text: string) => Uint8Array.from(text, (character) => character.codePointAt(0)!);
const uint32 = (value: number) => String.fromCodePoint(...[24, 16, 8, 0].map((shift) => (value >>> shift) & 0xff));
const app1 = (content: string) => {
  const length = content.length + 2;
  return `\u{FF}\u{E1}${String.fromCodePoint(length >> 8, length & 0xff)}${content}`;
};

const xmp = (attributes: string) => app1(`http://ns.adobe.com/xap/1.0/\0<rdf:Description ${attributes}/>`);
const cardboardXmp = xmp(`GImage:Mime="image/jpeg" GAudio:Mime="audio/mp4a-latm" xmpNote:HasExtendedXMP="${GUID}"`);

const extendedXmp = (content: string, guid = GUID) => {
  const partLength = 40;
  const parts: string[] = [];
  for (let offset = 0; offset < content.length; offset += partLength) {
    const part = content.slice(offset, offset + partLength);
    parts.push(app1(`http://ns.adobe.com/xmp/extension/\0${guid}${uint32(content.length)}${uint32(offset)}${part}`));
  }
  return parts;
};

const jpeg = (...segments: string[]) => toBytes(`\u{FF}\u{D8}${segments.join('')}\u{FF}\u{DA}\0\u{2}image`);
const data = `<rdf:Description GImage:Data="${btoa('right eye')}" GAudio:Data="${btoa('sound')}"/>`;

describe('parseCardboardPhoto', () => {
  it('should get the right eye and the sound', async () => {
    const photo = parseCardboardPhoto(jpeg(cardboardXmp, ...extendedXmp(data)));
    await expect(photo?.rightEye?.text()).resolves.toBe('right eye');
    expect(photo?.rightEye?.type).toBe('image/jpeg');
    await expect(photo?.audio?.text()).resolves.toBe('sound');
    expect(photo?.audio?.type).toBe('audio/mp4');
  });

  it('should support parts in any order and ignore those of other metadata', async () => {
    const other = extendedXmp('GImage:Data="b3RoZXI="', GUID.replaceAll('0', '9'));
    const photo = parseCardboardPhoto(jpeg(...other, ...extendedXmp(data).toReversed(), cardboardXmp));
    await expect(photo?.rightEye?.text()).resolves.toBe('right eye');
  });

  it('should support photos without sound', () => {
    const photo = parseCardboardPhoto(jpeg(cardboardXmp, ...extendedXmp(`GImage:Data="${btoa('right eye')}"`)));
    expect(photo?.rightEye).toBeDefined();
    expect(photo?.audio).toBeUndefined();
  });

  it.each([
    ['other panoramas', jpeg(xmp('GPano:ProjectionType="equirectangular"'))],
    ['photos that lost their extended metadata', jpeg(cardboardXmp)],
    ['images without metadata', jpeg()],
    ['other files', toBytes('not a jpeg')],
    ['empty files', new Uint8Array()],
  ])('should ignore %s', (_, bytes) => {
    expect(parseCardboardPhoto(bytes)).toBeUndefined();
  });
});

describe('loadCardboardPhoto', () => {
  const stubFetch = (...chunks: Uint8Array[]) => {
    const cancel = vi.fn();
    const pull = vi.fn((controller: ReadableStreamDefaultController) => {
      const chunk = chunks.shift();
      if (chunk) {
        controller.enqueue(chunk);
      } else {
        controller.close();
      }
    });
    const body = new ReadableStream({ pull, cancel }, { highWaterMark: 0 });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body)));
    return { cancel, pull };
  };

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should load a photo in chunks', async () => {
    const bytes = jpeg(cardboardXmp, ...extendedXmp(data));
    stubFetch(bytes.slice(0, 3), bytes.slice(3, 50), bytes.slice(50, 300), bytes.slice(300));
    const photo = await loadCardboardPhoto('photo');
    await expect(photo?.audio?.text()).resolves.toBe('sound');
  });

  it('should stop downloading other images', async () => {
    const { cancel, pull } = stubFetch(jpeg(xmp('GPano:ProjectionType="equirectangular"')), new Uint8Array(100));
    await expect(loadCardboardPhoto('photo')).resolves.toBeUndefined();
    expect(cancel).toHaveBeenCalled();
    expect(pull).toHaveBeenCalledTimes(1);
  });
});
