# Install and open

There are two ways to view a map.

| | Desktop app | Browser preview |
|---|---|---|
| Opens | `.cfn` | `.json` |
| Size | Large projects | Up to 10 MiB, 10,000 symbols and 50,000 relationships |
| System | Linux with Landlock ABI 4 (kernel 6.7 or newer) | Any system with a current browser |

Both only read the file and process it on your computer.

## Desktop app

You need Node 24, stable Rust and a C toolchain.

```bash
git clone https://github.com/soulredcat/CodingFlowNode.git
cd CodingFlowNode
npm ci
npm run package
sudo apt install ./release/codingflownode_0.1.0_amd64.deb
```

After that, start **CodingFlowNode** from the application menu. To skip the installation, build once and start the app from the source folder.

```bash
npm run build
npm start -- /path/to/project.cfn
```

## Browser preview

From the same folder, after `npm ci`, start the preview.

```bash
npm run dev
```

Open the address that the command prints, then choose a JSON map.

## Open a map

- Press **Ctrl+O** and choose the file.
- Or drop one file on the window.

The desktop app starts checking the whole file as soon as it opens. You can use the map meanwhile. The status at the bottom left changes from **Verification in progress** to **Integrity verified**. If the check fails, the app closes the map and tells you why.

Click the file name at the top left for the size of the map, the date it was made, and the **Reload** and **Close map** buttons. **Reload** is only in the desktop app. Use it after you replace the file with a newer one.

Next: [Read the map](Read-the-map.md)
