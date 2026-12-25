"""Measure the angle of a camera's panoramas, to add it to src/cameras.ts.

Usage: python calibrate.py PANORAMA PHOTO [PHOTO ...] [--lens MM]

The photos are ordinary ones of the same scene, taken without zoom from about the same place. Their lens angle is known, so
finding them in the panorama gives its scale. --lens is the focal length as a 35 mm equivalent, for cameras that don't
record it. A phone with several lenses needs the value of the lens that took the photo.

Requires numpy, opencv-python-headless and pillow.
"""

import argparse

import cv2
import numpy as np
from PIL import Image, ImageOps

Image.MAX_IMAGE_PIXELS = None
FILM_DIAGONAL = 43.27
MIN_MATCHES = 30


def load(path, size):
    image = Image.open(path)
    lens = image.getexif().get_ifd(0x8769).get(0xA405)
    image = ImageOps.exif_transpose(image).convert("L")
    long_side = max(image.size)
    image.thumbnail((size, size), Image.LANCZOS)
    return np.asarray(image), lens, long_side


def to_cylinder(photo, focal):
    """Project a photo the way a sweep does, where every column has the same angle."""
    h, w = photo.shape
    limit = int(np.arctan(w / 2 / focal) * focal)
    x, y = np.meshgrid(np.arange(-limit, limit) / focal, np.arange(h) - h / 2)
    return cv2.remap(
        photo,
        (np.tan(x) * focal + w / 2).astype("f4"),
        (y / np.cos(x) + h / 2).astype("f4"),
        cv2.INTER_LINEAR,
    )


def measure(panorama, photo, lens):
    focal = lens / FILM_DIAGONAL * np.hypot(*photo.shape)
    sift = cv2.SIFT_create(6000)
    points_a, found_a = sift.detectAndCompute(to_cylinder(photo, focal), None)
    points_b, found_b = sift.detectAndCompute(panorama, None)
    if found_a is None or found_b is None:
        return None
    pairs = [pair for pair in cv2.BFMatcher().knnMatch(found_a, found_b, k=2) if len(pair) == 2]
    good = [a for a, b in pairs if a.distance < 0.72 * b.distance]
    if len(good) < MIN_MATCHES:
        return None
    matrix, inliers = cv2.estimateAffinePartial2D(
        np.float32([points_a[m.queryIdx].pt for m in good]),
        np.float32([points_b[m.trainIdx].pt for m in good]),
        ransacReprojThreshold=6,
    )
    if matrix is None or inliers.sum() < MIN_MATCHES:
        return None
    scale = np.hypot(matrix[0, 0], matrix[1, 0])
    return np.degrees(panorama.shape[1] / (scale * focal)), int(inliers.sum())


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("panorama")
    parser.add_argument("photos", nargs="+")
    parser.add_argument("--lens", type=float)
    args = parser.parse_args()

    panorama, _, long_side = load(args.panorama, 2400)
    if panorama.shape[0] > panorama.shape[1]:
        parser.error("the panorama is taller than it is wide")
    results = []
    for path in args.photos:
        photo, lens, _ = load(path, 1100)
        lens = args.lens or lens
        result = measure(panorama, photo, lens) if lens else None
        if not result:
            print(f"{path}: {'no match' if lens else 'no lens recorded, use --lens'}")
            continue
        results.append(result[0])
        print(f"{path}: {result[0]:.0f} degrees wide ({result[1]} matching points)")
    if results:
        angle = float(np.median(results))
        height = angle * panorama.shape[0] / panorama.shape[1]
        print(f"{angle:.0f} degrees wide, {height:.0f} high, {angle / long_side:.4f} per pixel")


if __name__ == "__main__":
    main()
