# Publishing

This project is prepared for publishing as a VS Code-compatible extension.

## Before Publishing

1. Create a real publisher account for the target registry.
2. Replace the placeholder `publisher` value in `package.json`.
3. Replace the placeholder `repository`, `bugs`, and `homepage` URLs in `package.json`.
4. Review the README, changelog, license, and extension name.
5. Bump the version in `package.json` for every published release.

## Visual Studio Marketplace

Install dependencies:

```powershell
npm install
```

Package locally:

```powershell
npm run package
```

Publish:

```powershell
npm run publish:marketplace
```

You need a Visual Studio Marketplace publisher and a personal access token.

## Open VSX

Open VSX is commonly used by VS Code-compatible editors outside the Microsoft Marketplace.

Publish:

```powershell
npm run publish:openvsx
```

You need an Open VSX access token.

## Notes

The `.vscodeignore` filename is part of the VSIX packaging standard. Keep that exact name even when targeting Cursor, Antigravity, or Open VSX.
