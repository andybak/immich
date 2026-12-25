export type PanoramaMetadata = {
  make?: string;
  model?: string;
  /** Size of the original file, before it is rotated. */
  width?: number;
  height?: number;
  /** Exif orientation, 5 to 8 when the camera was turned on its side. */
  orientation?: number;
  /** Focal length of the lens as its equivalent on a 35 mm camera. */
  focalLength35mm?: number;
  /** Angle of the sweep in degrees, as recorded by the camera. */
  recordedAngle?: number;
  /** Size of the frames of a sweep and of the area made from them, both in pixels of the frames. */
  frames?: {
    width: number;
    height: number;
    sourceWidth: number;
    sourceHeight: number;
  };
};

const HEADER_SIZE = 256 * 1024;

type Entry = { type: number; count: number; offset: number };

const TYPE_SIZES: Record<number, number> = {
  1: 1,
  2: 1,
  3: 2,
  4: 4,
  5: 8,
  6: 1,
  7: 1,
  8: 2,
  9: 4,
  10: 8,
};

/** Reader for the TIFF structure of Exif data. Values outside of the data are undefined. */
class Tiff {
  private readonly view: DataView;
  private readonly littleEndian: boolean;

  constructor(view: DataView) {
    this.view = view;
    this.littleEndian = view.byteLength > 2 && view.getUint8(0) === 0x49;
  }

  uint16(offset: number) {
    return offset >= 0 && offset + 2 <= this.view.byteLength
      ? this.view.getUint16(offset, this.littleEndian)
      : undefined;
  }

  uint32(offset: number) {
    return offset >= 0 && offset + 4 <= this.view.byteLength
      ? this.view.getUint32(offset, this.littleEndian)
      : undefined;
  }

  text(offset: number, length: number) {
    const end = Math.min(offset + length, this.view.byteLength);
    let text = '';
    for (let i = offset; i < end && this.view.getUint8(i) !== 0; i++) {
      text += String.fromCodePoint(this.view.getUint8(i));
    }
    return text.trim();
  }

  directory(offset: number | undefined) {
    const entries = new Map<number, Entry>();
    const count = offset ? (this.uint16(offset) ?? 0) : 0;
    for (let i = 0; i < count; i++) {
      const start = offset! + 2 + i * 12;
      const tag = this.uint16(start);
      const type = this.uint16(start + 2);
      const length = this.uint32(start + 4);
      if (tag === undefined || type === undefined || length === undefined) {
        break;
      }
      const isInline = (TYPE_SIZES[type] ?? 1) * length <= 4;
      const valueOffset = isInline ? start + 8 : this.uint32(start + 8);
      if (valueOffset !== undefined) {
        entries.set(tag, { type, count: length, offset: valueOffset });
      }
    }
    return entries;
  }

  number(entry?: Entry) {
    return (
      entry &&
      (entry.type === 3 ? this.uint16(entry.offset) : this.uint32(entry.offset))
    );
  }

  string(entry?: Entry) {
    return (entry && this.text(entry.offset, entry.count)) || undefined;
  }
}

const readExif = (view: DataView): PanoramaMetadata => {
  const tiff = new Tiff(view);
  const main = tiff.directory(tiff.uint32(4));
  const exif = tiff.directory(tiff.number(main.get(0x87_69)));
  const metadata: PanoramaMetadata = {
    make: tiff.string(main.get(0x01_0f)),
    model: tiff.string(main.get(0x01_10)),
    orientation: tiff.number(main.get(0x01_12)),
    focalLength35mm: tiff.number(exif.get(0xa4_05)) || undefined,
  };

  const note = exif.get(0x92_7c);
  if (!note) {
    return metadata;
  }
  const signature = tiff.text(note.offset, 12);
  if (signature === 'Panasonic') {
    const tags = tiff.directory(note.offset + 12);
    metadata.recordedAngle = tiff.number(tags.get(0x94)) || undefined;
  } else if (signature.startsWith('SONY')) {
    const panorama = tiff.directory(note.offset + 12).get(0x10_03);
    if (panorama) {
      const [width, height, sourceWidth, sourceHeight] = [8, 9, 10, 11].map(
        (i) => tiff.uint32(panorama.offset + i * 4),
      );
      if (width && height && sourceWidth && sourceHeight) {
        metadata.frames = { width, height, sourceWidth, sourceHeight };
      }
    }
  }
  return metadata;
};

/** Read what is needed from the start of a JPEG file. Other files and damaged metadata give an empty result. */
export const parseMetadata = (bytes: Uint8Array): PanoramaMetadata => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let metadata: PanoramaMetadata = {};
  if (view.byteLength < 4 || view.getUint16(0) !== 0xff_d8) {
    return metadata;
  }

  let offset = 2;
  while (offset + 9 <= view.byteLength && view.getUint8(offset) === 0xff) {
    const marker = view.getUint8(offset + 1);
    const end = offset + 2 + view.getUint16(offset + 2);
    // Start of frame, except for the markers in the same range that mean something else
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc
    ) {
      return {
        ...metadata,
        height: view.getUint16(offset + 5),
        width: view.getUint16(offset + 7),
      };
    }
    if (marker === 0xda) {
      break;
    }
    if (
      marker === 0xe1 &&
      !metadata.make &&
      view.getUint32(offset + 4) === 0x45_78_69_66
    ) {
      const start = offset + 10;
      metadata = readExif(
        new DataView(
          view.buffer,
          view.byteOffset + start,
          Math.min(end, view.byteLength) - start,
        ),
      );
    }
    offset = end;
  }
  return metadata;
};

/** Download only the start of a file, which holds its metadata. */
export const loadMetadata = async (
  url: string,
  signal?: AbortSignal,
): Promise<PanoramaMetadata> => {
  const response = await fetch(url, {
    headers: { Range: `bytes=0-${HEADER_SIZE - 1}` },
    signal,
  });
  if (!response.ok || !response.body) {
    return {};
  }

  // The server may ignore the range and send all of it.
  const bytes = new Uint8Array(HEADER_SIZE);
  const reader = response.body.getReader();
  let length = 0;
  while (length < HEADER_SIZE) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    const part = value.subarray(0, HEADER_SIZE - length);
    bytes.set(part, length);
    length += part.length;
  }
  await reader.cancel().catch(() => {});
  return parseMetadata(bytes.subarray(0, length));
};
