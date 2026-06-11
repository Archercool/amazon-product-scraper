---
name: amazon-product-scraper
description: Scrape Amazon product pages for main/alt images, title, bullet points, description, features, and specifications, then save images to disk and generate a Word document with the text data. Trigger when the user provides an Amazon product URL and wants to archive/extract the listing locally.
---

# Amazon Product Scraper

Extract product data from an Amazon product page: main image + alt images (downloaded to a local folder), and title, bullet points, description, features, and specifications (written into a Word document). All assets are saved into E:\Amazon\YYYY-MM-DD-ASIN\.

Uses Playwright headless Chromium for scraping, the bundled `download_images.py` for image downloads, and `docx-js` (via the built-in `docx` skill) for Word document generation.

## Workflow

When invoked with an Amazon URL, follow these steps.

### Step 1 - Extract ASIN and create folder

Extract the 10-character ASIN from the URL. Patterns: /dp/ASIN, /product/ASIN, ?asin=ASIN, &asin=ASIN.

Get today date as YYYY-MM-DD, create: E:\Amazon\YYYY-MM-DD-ASIN\

Example: for URL https://www.amazon.com/dp/B0C1H5T3KQ on June 12, 2026 -> E:\Amazon\2026-06-12-B0C1H5T3KQ\

### Step 2 - Scrape product data via Playwright

Run the bundled `scrape_amazon.cjs` script which uses Playwright headless Chromium. It handles geo-blocking (sets US cookies to access amazon.com from any region) and optionally sets a delivery zip code.

```
node <skill_dir>\scripts\scrape_amazon.cjs --url <product_url> --output <target_folder>\product_data.json [--zip 10010]
```

Parameters:
- `--url`: The Amazon product URL
- `--output`: Path to save the extracted data as JSON
- `--zip`: (Optional) US zip code to set as delivery location (e.g. 10010 for New York)

The script extracts the following fields:

```json
{
  "asin": "B0C1H5T3KQ",
  "product_url": "https://www.amazon.com/dp/B0C1H5T3KQ",
  "title": "Product Name",
  "price": "$29.99",
  "main_image": "https://m.media-amazon.com/images/I/...jpg",
  "main_image_urls": ["https://...", "https://..."],
  "additional_image_urls": ["https://...1.jpg", "https://...2.jpg"],
  "bullet_points": ["Point 1", "Point 2"],
  "description": "Full description text...",
  "features": ["Feature 1", "Feature 2"],
  "specifications": {"Brand": "Example", "Color": "Black"}
}
```

### Step 3 - Download images

Update the JSON to include `"images_dir": "E:\\Amazon\\YYYY-MM-DD-ASIN\\"` then run:

```
python <skill_dir>\scripts\download_images.py --urls <json_array_of_urls> --output-dir <target_folder>
```

Gather URLs from `main_image_urls` and `additional_image_urls`. Put the main image URL first. The script names the first image main.jpg and subsequent images img_01.jpg, img_02.jpg, etc.

### Step 4 - Create the Word document

Use the built-in `docx` skill for Word document generation. Follow its `Creating New Documents` workflow. It uses `docx-js` (install: `npm install -g docx`).

For convenience, a pre-built script is available:

```
node <skill_dir>\scripts\create_docx.cjs --input <target_folder>/product_data.json --output <target_folder>/product_info.docx
```

This script auto-installs docx-js if not found. It embeds images from `images_dir` into the document.

### Step 5 - Cleanup

Delete the temporary JSON file if desired.

## Scripts reference

### `scripts/scrape_amazon.cjs`
Main scraper using Playwright headless Chromium. Handles: geo-blocking bypass (US cookies), optional zip code setting, and full data extraction. Usage:

```
node scripts/scrape_amazon.cjs --url <product_url> --output <data.json> [--zip <zipcode>]
```

### `scripts/download_images.py`
Downloads images from URLs into the output directory. Handles comma-separated or JSON array URLs. Retries 3 times with proper browser headers. Usage:

```
python scripts/download_images.py --urls "[http://...,http://...]" --output-dir <folder>
```

### `scripts/create_docx.cjs`
Node.js script that creates a Word document from JSON data using `docx-js`. Auto-installs if missing. Usage:

```
node scripts/create_docx.cjs --input <data.json> --output <output.docx>
```

## Notes

- Amazon.com pages will redirect to regional sites like amazon.sg when accessed from Asia. The scraping script sets US cookies to bypass this.
- Playwright and Chromium are pre-installed on this machine. If missing, the script auto-installs them.
- Some products may not have Features or a full Description section in the DOM.
- The price format may have double-dots (e.g. "81..99") from the a-price-whole/a-price-fraction elements. Clean this up if needed.