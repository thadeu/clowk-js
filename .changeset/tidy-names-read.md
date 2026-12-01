---
'@clowk/core': patch
---

`decodeClaims` now reads the JWT payload as UTF-8, so a claim such as `name: "João"` comes out right, and it puts back the base64 padding before `atob`, which Hermes (React Native) needs. It does not use `TextDecoder` or `Buffer`.
