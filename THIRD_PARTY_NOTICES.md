# Third-party notices

This plugin's account settings, QR sign-in, DSH credential-vault storage,
credits display, model enable/disable state, and settings-card browser code
were ported and adapted from:

- **@jamesguooo/dsh-raccoon-connect** (`https://github.com/nk6tnyvw2z-pixel/dsh-raccoon-connect`), version 0.1.2, commit `65341b4`, Copyright (c) 2026 nk6tnyvw2z-pixel, MIT License.

Ported/adapted portions include `client.js`, `lib/host.js`, `lib/upstream.js`,
`lib/account-store.js`, `lib/catalog-store.js`, `lib/paths.js`, and `lib/qr.js`.
They were modified for this repository's package name, route and control-key
names, storage paths, configurable refresh backoff, shared three-hour
restriction cooldown, optional credentials service, read-only desktop login
fallback, and billing metadata. Chat dispatch uses this repository's own
in-process adapter (`lib/request-adapter.js`, `lib/transport.js`) instead of a
local HTTP shim.

The original MIT license of that project:

```text
MIT License

Copyright (c) 2026 nk6tnyvw2z-pixel

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

QRCode rendering uses the vendored **qrcode-generator** by Kazuhiko Arase
(Copyright (c) 2009 Kazuhiko Arase), licensed under the MIT License; see the
license header in `lib/vendor/qrcode.cjs`.
