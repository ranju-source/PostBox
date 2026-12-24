# Postbox

Postbox is a local-first desktop API client for macOS, Windows and Linux. You build a request, send it and read the response. Everything is stored on your computer. There is no account, and the app contacts nothing except the servers you call.

This is phase 1:

- Requests with any method, query parameters, path variables, headers and every common body type: JSON and other raw text, form data with files, URL-encoded, a single file, and GraphQL.
- Send, cancel, time limit, redirect and SSL verification settings.
- Status, time breakdown, size, headers and cookies, with pretty, raw and preview views, search and save to file.
- A console with the raw request and response, a cookie manager, a searchable history, and tabs that survive a restart.
- Light and dark themes.

Collections, environments, authentication helpers, scripts and import come in later phases.

## Set up

You need [Node.js](https://nodejs.org) 22.19 or newer (24 LTS is recommended) and Git. No compiler is needed.

```bash
git clone https://github.com/ranju-source/PostBox.git
cd PostBox
npm ci
npm start
```

`npm start` builds the app and opens it. `npm run dev` opens it with live reload while you change the code.

| System            | Notes                                                                                                |
| ----------------- | ---------------------------------------------------------------------------------------------------- |
| macOS 13 or newer | Works on Apple silicon and Intel.                                                                    |
| Windows 10 or 11  | Use PowerShell or Command Prompt. If PowerShell refuses to run `npm`, use `npm.cmd`.                 |
| Linux             | Needs a desktop session. On Ubuntu 23.10 and newer, see [the sandbox note](#ubuntu-and-the-sandbox). |

### Ubuntu and the sandbox

Ubuntu 23.10 and newer stop apps from using the Chromium sandbox unless an AppArmor profile allows it. The `.deb` installer adds that profile. For `npm start` and the AppImage, allow it until the next restart:

```bash
sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0
```

Do not start Postbox with `--no-sandbox`. That removes a protection against hostile responses.

## Installers

```bash
npm run package
```

This writes installers for the system you run it on to `apps/desktop/release`: a `.dmg` on macOS, an `.exe` on Windows, and an `.AppImage` and a `.deb` on Linux. Every CI run also builds them. Open the run on the Actions tab and look under Artifacts.

The installers are **unsigned**, so your system warns you the first time:

- **macOS:** open the app once, then go to System Settings, Privacy & Security, and choose Open Anyway. If macOS says that the app is damaged, run `xattr -dr com.apple.quarantine /Applications/Postbox.app`.
- **Windows:** in the SmartScreen window, choose More info, then Run anyway.
- **Linux:** `sudo apt install ./Postbox-*.deb`, or make the AppImage executable and run it.

## Try it by hand

Start the local test server in a second terminal. It needs no internet connection, and it prints each request that arrives.

```bash
npm run test-server
```

1. **JSON:** choose POST, enter `http://127.0.0.1:4010/echo`, open Body, choose Raw, type some JSON and send. The response repeats what arrived.
2. **File upload:** send a file as Form data to `http://127.0.0.1:4010/upload`. Compare the SHA-256 in the response with the one of your file: `shasum -a 256 <file>` on macOS, `sha256sum <file>` on Linux, `Get-FileHash <file>` in PowerShell.
3. **Cancel:** send a GET to `http://127.0.0.1:4010/slow?ms=30000` and press Cancel. It stops at once, and the server prints that the client went away.
4. **SSL:** send a GET to `https://127.0.0.1:4011/json`. It fails, because the certificate is self-signed. Turn off "Verify SSL certificate" in the request's Settings and send again.
5. **Restart:** leave a few tabs unsent, quit Postbox and open it again.
6. **Preview:** send a GET to `http://127.0.0.1:4010/html` and choose Preview. The page's scripts do not run.
7. **Offline:** disconnect from the internet and repeat any of these.

## How your data is protected

- Requests, history and settings are in a SQLite file. Settings shows the folder.
- Tokens, cookies, request bodies and response bodies are encrypted with AES-256-GCM. The key is protected by the macOS Keychain, Windows DPAPI or the Linux keyring. A Linux computer without a keyring asks you to choose a passphrase, or to keep secrets only until you quit.
- Values under sensitive names, such as `Authorization` or `api_key`, are treated as secrets. You can mark any other row with its lock. Secrets are masked in the window, the console, the history and the logs.
- A secret that you type into the **path** of an address, or under an ordinary parameter name, is not recognised. Mark the parameter as a secret instead.
- Previews run without scripts, forms or network access. You can allow remote images and styles for one response.

## Develop

| Command                 | What it does                                                      |
| ----------------------- | ----------------------------------------------------------------- |
| `npm run lint`          | ESLint, with the import rules between packages, and Prettier      |
| `npm run format`        | Formats every file                                                |
| `npm run typecheck`     | Checks the types of all packages                                  |
| `npm test`              | Unit and integration tests in plain Node                          |
| `npm run test:e2e`      | Builds the app and tests it in a real window                      |
| `npm run test:packaged` | Tests the app from `npm run package`, or the one at `POSTBOX_APP` |

All tests use the local test server and never a public website.

```
apps/desktop          The Electron app: main process, preload and React UI
packages/core         Types, URL handling, formatting and masking, without side effects
packages/http-engine  Sends requests, on top of undici
packages/storage      SQLite, migrations and encryption
tools/test-server     The local server for tests and for trying things out
tools/lint            The import rules between packages, and their test
```

`core`, `http-engine` and `storage` never import Electron or UI code. The UI imports only `core` and the IPC contract in `apps/desktop/src/shared`. `npm run lint` fails when either rule is broken.
