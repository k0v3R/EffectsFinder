# Third-party notices

EffectsFinder is original code licensed under the MIT license ([LICENSE](LICENSE)).
It bundles or downloads the following third-party components.

## Microsoft WebView2 SDK

The native search window (`EffectsFinderShell.exe`) uses the Microsoft Web View2 SDK
(`Microsoft.Web.WebView2.Core.dll`, `Microsoft.Web.WebView2.WinForms.dll`, `WebView2Loader.dll`).

- License: BSD 3-Clause, Copyright (C) Microsoft Corporation. Full text:
  <https://www.nuget.org/packages/Microsoft.Web.WebView2>
- The SDK is **not** stored in this repository. `scripts/build-hotkey.ps1`
  downloads it from NuGet at build time. A local build therefore does not
  redistribute Microsoft binaries through GitHub.
- The WebView2 **Runtime** is a Windows component (built into Windows 11;
  a free download on Windows 10). This project does not distribute it.

BSD 3-Clause text (from the SDK package):

```
Copyright (C) Microsoft Corporation. All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

   * Redistributions of source code must retain the above copyright
notice, this list of conditions and the following disclaimer.
   * Redistributions in binary form must reproduce the above
copyright notice, this list of conditions and the following disclaimer
in the documentation and/or other materials provided with the
distribution.
   * The name of Microsoft Corporation, or the names of its contributors
may not be used to endorse or promote products derived from this
software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

The SDK package also carries a Microsoft NOTICE covering transitive
components (ANTLR 3 / StringTemplate 4, BSD 3-Clause). Those libraries are
not linked into EffectsFinder; the official NOTICE is reproduced in the
NuGet package that `build-hotkey.ps1` downloads.

## Adobe

This project is not affiliated with, endorsed by, or sponsored by Adobe.
Adobe, Premiere Pro, Creative Cloud, ExtendScript, CEP and UXP are trademarks
of Adobe Inc. QE DOM is an undocumented Adobe scripting interface; no Adobe
SDK, header or sample code is redistributed here.

## Fonts and icons

UI text uses the system font stack (Segoe UI on Windows). Icons are original
inline SVG. No third-party icon font or webfont is shipped.
