// Unsigned Mac builds: give the Mac app an ad-hoc signature. Without one, Apple
// silicon Macs report the downloaded app as "damaged" instead of unverified.
// Remove the ad-hoc signature once builds are signed with an Apple Developer ID.
const { execFileSync } = require("child_process");
const path = require("path");

// Mac and Windows only: load the app only from app.asar, and check app.asar against the
// hash in the app. Linux ships without asar ("asar": false), so these fuses would stop it.
// The fuses in package.json (all platforms) are flipped after this, right before signing.
async function asarFuses(context) {
  const { FuseVersion, FuseV1Options } = await import("@electron/fuses");
  await context.packager.addElectronFuses(context, {
    version: FuseVersion.V1,
    resetAdHocDarwinSignature: false, // the ad-hoc signature below, and the package.json fuses after it, sign again
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
  });
}

exports.default = async function afterPack(context) {
  const mac = context.electronPlatformName === "darwin";
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  // Finder and iCloud metadata on copied files makes codesign refuse the bundle.
  if (mac) execFileSync("xattr", ["-cr", app]);
  if (mac || context.electronPlatformName === "win32") await asarFuses(context);
  if (!mac || process.env.CSC_LINK) return;
  execFileSync("codesign", ["--force", "--deep", "--sign", "-", app], { stdio: "inherit" });
};
