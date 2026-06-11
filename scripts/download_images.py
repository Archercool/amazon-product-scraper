#!/usr/bin/env python3
"""Download images from URLs to a specified directory.

Usage:
    python download_images.py --urls <json_or_comma_sep> --output-dir <dir>

Accepts one or more image URLs (comma-separated or as a JSON array) and
downloads each into --output-dir with filenames like main.jpg, img_01.jpg, ...
"""

import argparse
import json
import os
import re
import sys
import time
from urllib.parse import urlparse

try:
    import requests
except ImportError:
    print("ERROR: 'requests' library is required. Install with: pip install requests")
    sys.exit(1)


def sanitize_filename(url, index):
    """Produce a safe filename from a URL or index."""
    parsed = urlparse(url)
    path = parsed.path
    # Try to preserve the file extension
    ext = ".jpg"
    match = re.search(r'\.(jpe?g|png|webp|gif|avif)(\?.*)?$', path, re.IGNORECASE)
    if match:
        ext = "." + match.group(1).lower()
        if ext == ".jpeg":
            ext = ".jpg"
    # Use index-based naming
    prefix = "main" if index == 0 else f"img_{index:02d}"
    return f"{prefix}{ext}"


def download_image(session, url, output_path, retries=3):
    """Download a single image with retries."""
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) "
            "Chrome/130.0.0.0 Safari/537.36"
        ),
        "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
        "Referer": "https://www.amazon.com/",
    }
    for attempt in range(retries):
        try:
            resp = session.get(url, headers=headers, timeout=30)
            resp.raise_for_status()
            content_type = resp.headers.get("Content-Type", "")
            if "image" not in content_type:
                print(f"  WARNING: Content-Type is '{content_type}' for {url}")
            with open(output_path, "wb") as f:
                f.write(resp.content)
            print(f"  Saved: {output_path} ({len(resp.content)} bytes)")
            return True
        except Exception as e:
            print(f"  Attempt {attempt+1}/{retries} failed for {url}: {e}")
            if attempt < retries - 1:
                time.sleep(2)
    print(f"  FAILED: {url}")
    return False


def main():
    parser = argparse.ArgumentParser(description="Download product images")
    parser.add_argument("--urls", required=True, help="Comma-separated URLs or JSON array string")
    parser.add_argument("--output-dir", required=True, help="Directory to save images")
    args = parser.parse_args()

    # Parse URLs
    raw = args.urls.strip()
    if raw.startswith("[") or raw.startswith('"'):
        urls = json.loads(raw)
        if isinstance(urls, str):
            urls = [urls]
    else:
        urls = [u.strip() for u in raw.split(",") if u.strip()]

    if not urls:
        print("No URLs provided.")
        return

    os.makedirs(args.output_dir, exist_ok=True)
    print(f"Downloading {len(urls)} image(s) to {args.output_dir}")

    session = requests.Session()
    success_count = 0
    for idx, url in enumerate(urls):
        filename = sanitize_filename(url, idx)
        output_path = os.path.join(args.output_dir, filename)
        if download_image(session, url, output_path):
            success_count += 1

    print(f"Done: {success_count}/{len(urls)} images downloaded successfully.")


if __name__ == "__main__":
    main()
