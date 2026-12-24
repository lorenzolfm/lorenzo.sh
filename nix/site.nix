# The site as it is served: the files in the repository, with the script and the
# stylesheet asked for by a name that changes when they do. Browsers keep files
# for hours, and a page must not get the script of an older one.
{
  lib,
  stdenvNoCC,
}:
stdenvNoCC.mkDerivation {
  name = "lorenzosh-site";
  src = lib.fileset.toSource {
    root = ../.;
    fileset = lib.fileset.unions [
      ../app.js
      ../assets
      ../index.html
      ../styles.css
    ];
  };
  installPhase = ''
    mkdir "$out"
    cp -r app.js assets index.html styles.css "$out"
    for file in app.js styles.css; do
      version="$(sha256sum "$file" | cut -c1-12)"
      sed -i -E "s#\"$file(\?v=[^\"]*)?\"#\"$file?v=$version\"#" "$out/index.html"
      grep -qF "\"$file?v=$version\"" "$out/index.html"
    done
  '';
}
