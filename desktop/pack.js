'use strict';
// Runs after the app folder is assembled, before the installers are made.
const path = require('node:path');
const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses');

exports.default = async ({ electronPlatformName, appOutDir, packager }) => {
  const name = electronPlatformName === 'win32' ? packager.appInfo.productFilename + '.exe' : packager.executableName;
  // Switch off the ways other programs could use the app's executable to run their own code.
  await flipFuses(path.join(appOutDir, name), {
    version: FuseVersion.V1,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
    [FuseV1Options.EnableCookieEncryption]: true,
    [FuseV1Options.GrantFileProtocolExtraPrivileges]: false,
  });
};
