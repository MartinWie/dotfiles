# pxm

Local CLI and agent skill for the standalone Pixelmator Pro on macOS. No MCP service, model key or third-party packages. Requires a logged-in desktop, Swift compiler and Automation permission for the calling host. The app can come to the foreground. Targets `com.pixelmatorteam.pixelmator.x` by ID because name lookup may resolve to Photomator.

## Install

Copy the entire `pixelmator` directory into `~/.pi/agent/skills/` and run `/reload` in Pi. The bundled script runs directly with Swift from Xcode Command Line Tools. No build or original checkout required.

```sh
skill="$HOME/.pi/agent/skills/pixelmator"
"$skill/scripts/pxm.swift" --help
bash "$skill/scripts/test.sh"  # live app test on a temporary copy of a system icon
# Optional shell shortcut for the examples below:
mkdir -p ~/.local/bin
ln -s "$skill/scripts/pxm.swift" ~/.local/bin/pxm
```

For shell use, put `~/.local/bin` on PATH or invoke the script directly. The test opens Pixelmator Pro; allow Automation if prompted. No Accessibility or Screen Recording required.

## Examples

```sh
pxm inspect photo.jpg
pxm edit photo.jpg --shadows 12 --highlights -10 --resize 1200x -o preview.png
pxm edit photo.jpg --crop 0,0,800,600 --enhance -o adjusted.jpg
pxm edit product.png --remove-background -o cutout.png
pxm --help
```

`inspect` reads single-image metadata via ImageIO, not Pixelmator layers. Width and height describe stored pixels before applying EXIF orientation. `edit` works from disk, not unsaved app changes. It opens a private byte copy, refers only to the opened document, exports, then requests close without saving. The destination directory must already exist and support hard links. Existing files are never replaced. Success prints JSON to stdout; failures exit nonzero. After a crash or interruption, check for a leftover `.pxm-<UUID>` directory beside the requested output and a matching temporary document in Pixelmator.

Order regardless of flag position: crop (top-left x,y,width,height), denoise, enhance, manual slider values, background removal, super resolution, resize. Slider values are absolute Pixelmator units. Use `--resize 800x` to preserve proportions. Export uses app defaults; metadata may be retained. No layered documents, RAW workflows or Photomator support yet.
