type Pixels = { data: ArrayLike<number>; width: number; height: number };

const median = (values: number[]) =>
  [...values].sort((a, b) => a - b)[values.length >> 1];

/**
 * Whether an image is a full sphere: the left and right edge join up, and the top and bottom row, which are each a single
 * point of the sphere, have less detail than the middle.
 * @param pixels of a small version of the image in RGBA, about 200 pixels high
 */
export const isSphere = ({ data, width, height }: Pixels) => {
  const margin = Math.floor(height / 10);
  if (width < 40 || margin < 8) {
    return false;
  }

  const channels = [0, 1, 2];
  const pixel = (x: number, y: number, channel: number) =>
    data[(y * width + x) * 4 + channel];
  const difference = (x1: number, x2: number) => {
    let best = Infinity;
    // Handheld panoramas don't join at exactly the same height.
    for (let shift = -6; shift <= 6; shift += 2) {
      let sum = 0;
      for (let y = margin; y < height - margin; y++) {
        for (const channel of channels) {
          sum += Math.abs(
            pixel(x1, y, channel) - pixel(x2, y + shift, channel),
          );
        }
      }
      best = Math.min(best, sum);
    }
    return best / (3 * (height - 2 * margin));
  };

  const unrelated: number[] = [];
  for (let i = 0; i < 40; i++) {
    const x = Math.floor((i * width) / 40);
    unrelated.push(
      difference(x, (x + Math.floor(width * (0.25 + (i % 5) / 10))) % width),
    );
  }
  const edges = difference(1, width - 2) / Math.max(1, median(unrelated));

  const detail = (y: number) => {
    let sum = 0;
    for (const channel of channels) {
      let total = 0;
      let squares = 0;
      for (let x = 0; x < width; x++) {
        const value = pixel(x, y, channel);
        total += value;
        squares += value * value;
      }
      sum += Math.sqrt(Math.max(0, squares / width - (total / width) ** 2));
    }
    return sum;
  };
  return (
    edges < 0.5 && Math.max(detail(1), detail(height - 2)) < detail(height >> 1)
  );
};
