// Permit bundling the opaque binary Regula license as a local asset
// and sharing the single authoritative demo SSOT modules from apps/web/src (read-only).
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const projectRoot = __dirname;
const webSrcRoot = path.resolve(projectRoot, '../web/src');

const config = getDefaultConfig(projectRoot);
config.watchFolders = Array.from(new Set([...(config.watchFolders || []), webSrcRoot]));
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(projectRoot, '../../node_modules'),
];
config.resolver.assetExts = Array.from(new Set([...config.resolver.assetExts, 'license']));

module.exports = config;
