# Vendored libraries

- `three.min.js`: three.js r187 (MIT, https://threejs.org), the same ES module build the games site uses
  (games.aceclan.lol `shared/vendor/three-ace.min.js`, which also bundles GLTFLoader). Loaded only when a page
  opens a 3D view (Garden Layout Designer's 3D button), never on page load.

three.js licence: MIT, Copyright © 2010-2026 three.js authors.
