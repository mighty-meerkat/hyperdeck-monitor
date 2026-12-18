// electron-builder afterPack hook: ad-hoc sign the packaged app before the DMG
// is built.
//
// electron-builder 25 treats `identity: "-"` as a certificate name and skips
// signing, which leaves Electron's original signature broken by packaging and
// makes macOS report a downloaded copy as "damaged". Re-signing every binary
// in the bundle with an ad-hoc signature gives it a valid, consistent
// signature. It is not notarized, so macOS still asks for approval once.
const { execFileSync } = require("child_process");
const path = require("path");

exports.default = async function adhocSign(context) {
  if (context.electronPlatformName !== "darwin") return;

  const appPath = path.join(
    context.appOutDir,
    `${context.packager.appInfo.productFilename}.app`
  );

  console.log(`  • ad-hoc signing  ${appPath}`);
  execFileSync("codesign", ["--force", "--deep", "--sign", "-", appPath], { stdio: "inherit" });
  execFileSync("codesign", ["--verify", "--deep", "--strict", appPath], { stdio: "inherit" });
};
