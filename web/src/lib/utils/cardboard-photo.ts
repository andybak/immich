import { sortBy } from 'lodash-es';

// Cardboard Camera photos (.vr.jpg) are regular panoramas for the left eye, with the image for the right eye and a sound
// recording embedded in the extended XMP metadata.
// See https://developers.google.com/vr/reference/cardboard-camera-vr-photo-format
export type CardboardPhoto = {
  rightEye?: Blob;
  audio?: Blob;
};

// These are identifiers, not links
/* eslint-disable unicorn/prefer-https */
const XMP_HEADER = 'http://ns.adobe.com/xap/1.0/\0';
const EXTENDED_XMP_HEADER = 'http://ns.adobe.com/xmp/extension/\0';
/* eslint-enable unicorn/prefer-https */
const GUID_LENGTH = 32;

const enum Marker {
  StartOfImage = 0xd8,
  StartOfScan = 0xda,
  App1 = 0xe1,
}

const toText = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes);

const getValue = (xmp: string, name: string) =>
  new RegExp(String.raw`${name}(?:\s*=\s*["']|>)([^"'<]*)`).exec(xmp)?.[1];

const decode = (xmp: string, name: string, type: string) => {
  const data = getValue(xmp, name);
  if (!data) {
    return;
  }
  try {
    return new Blob([Uint8Array.from(atob(data), (character) => character.codePointAt(0)!)], { type });
  } catch {
    // ignore invalid base64
  }
};

type Header = {
  xmp?: string;
  extendedXmp: Uint8Array[];
  /** False if more data is needed to reach the image itself. */
  isComplete: boolean;
};

const readHeader = (bytes: Uint8Array): Header => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const header: Header = { extendedXmp: [], isComplete: false };
  if (bytes.length < 4) {
    return header;
  }
  if (view.getUint8(0) !== 0xff || view.getUint8(1) !== Marker.StartOfImage) {
    return { ...header, isComplete: true };
  }

  let offset = 2;
  while (offset + 4 <= bytes.length) {
    const marker = view.getUint8(offset + 1);
    if (view.getUint8(offset) !== 0xff || marker === Marker.StartOfScan) {
      return { ...header, isComplete: true };
    }

    const end = offset + 2 + view.getUint16(offset + 2);
    if (end > bytes.length) {
      break;
    }
    if (marker === Marker.App1) {
      const content = bytes.subarray(offset + 4, end);
      const start = toText(content.subarray(0, EXTENDED_XMP_HEADER.length));
      if (start.startsWith(XMP_HEADER)) {
        header.xmp = toText(content.subarray(XMP_HEADER.length));
      } else if (start === EXTENDED_XMP_HEADER) {
        header.extendedXmp.push(content.subarray(EXTENDED_XMP_HEADER.length));
      }
    }
    offset = end;
  }
  return header;
};

const isCardboardPhoto = (xmp?: string) => !!xmp && /G(?:Image|Audio):Mime/.test(xmp);

const joinExtendedXmp = (chunks: Uint8Array[], guid?: string) => {
  const parts = chunks
    .filter((chunk) => toText(chunk.subarray(0, GUID_LENGTH)) === guid)
    .map((chunk) => ({
      // The GUID is followed by the full length and the offset of this part.
      offset: new DataView(chunk.buffer, chunk.byteOffset).getUint32(GUID_LENGTH + 4),
      text: toText(chunk.subarray(GUID_LENGTH + 8)),
    }));
  return sortBy(parts, 'offset')
    .map(({ text }) => text)
    .join('');
};

export const parseCardboardPhoto = (bytes: Uint8Array): CardboardPhoto | undefined => {
  const { xmp, extendedXmp } = readHeader(bytes);
  if (!xmp || !isCardboardPhoto(xmp)) {
    return;
  }

  const extended = joinExtendedXmp(extendedXmp, getValue(xmp, 'xmpNote:HasExtendedXMP'));
  const rightEye = decode(extended, 'GImage:Data', getValue(xmp, 'GImage:Mime') ?? 'image/jpeg');
  // The mime type in the metadata is that of the codec, but the data is an MP4 file.
  const audio = decode(extended, 'GAudio:Data', 'audio/mp4');
  return rightEye || audio ? { rightEye, audio } : undefined;
};

/** Load the additional data of a Cardboard Camera photo. Downloads of other images are stopped after their metadata. */
export const loadCardboardPhoto = async (url: string, signal?: AbortSignal) => {
  const response = await fetch(url, { signal });
  if (!response.ok || !response.body) {
    return;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let isConfirmed = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    chunks.push(value);
    if (isConfirmed) {
      continue;
    }

    const { xmp, isComplete } = readHeader(new Uint8Array(await new Blob(chunks).arrayBuffer()));
    if (!xmp && !isComplete) {
      continue;
    }
    isConfirmed = isCardboardPhoto(xmp);
    if (!isConfirmed) {
      await reader.cancel();
      return;
    }
  }
  return parseCardboardPhoto(new Uint8Array(await new Blob(chunks).arrayBuffer()));
};
