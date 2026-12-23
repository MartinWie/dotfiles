---
name: pixelmator
description: Edit existing photos and raster images locally with Pixelmator Pro using pxm. Crop, resize, adjust light and color, denoise, enhance, remove backgrounds, upscale or export PNG, JPEG and WebP.
---

Use the bundled `scripts/pxm.swift` for every `pxm` command below. Resolve it relative to this SKILL.md and invoke it by absolute path, e.g. `"$skill_dir/scripts/pxm.swift" --help`. No global CLI or build is required. Requires macOS, Swift (Xcode Command Line Tools) and standalone Pixelmator Pro; do not substitute Photomator or automate the front window. RAW files must first be developed to a supported raster format.

1. Run `pxm inspect "input.jpg"` and read the image when visual judgment is needed. Dimensions are encoded pixels; account for EXIF orientation. For large inputs, create a small PNG preview in a private temporary directory with `pxm edit "input.jpg" --resize 1200x -o "$dir/before.png"`. Don't upscale small originals just for review.
2. Choose the smallest set of edits that meets the request. Start with modest values; these are Pixelmator slider units, not EV. For example `pxm edit "input.jpg" --shadows 12 --highlights -8 --vibrance 6 -o "$dir/candidate.png"`. Use `--enhance` only when automatic grading is wanted. Manual values replace the corresponding enhanced sliders.
3. Read the candidate, compare against the original and check clipping, skin tones, crop and cutout edges as applicable. Retry from the original with a new filename, not a compressed preview. Avoid ML steps when exact pixels matter.
4. Export to a new path on a volume supporting hard links (e.g. local APFS) and check the returned JSON dimensions and format. Use PNG for cutouts. Never overwrite the original. Remove only temporary previews you created. Report any operation you couldn't verify.

Order is fixed: crop (X,Y,width,height), denoise, enhance, sliders, background removal, super resolution, resize. `--resize 800x` preserves aspect; `800x600` requests exact dimensions and may stretch. If automation fails, check macOS Privacy & Security → Automation and Pixelmator dialogs; don't dismiss unrelated dialogs or close user documents.
