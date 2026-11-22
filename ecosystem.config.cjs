const fs = require('fs');
const path = require('path');

function readBuildInfo() {
  try {
    const raw = fs.readFileSync(path.resolve(__dirname, 'build-info.json'), 'utf8');
    const parsed = JSON.parse(raw);
    if (typeof parsed.buildNumber === 'number' && Number.isFinite(parsed.buildNumber)) {
      return {
        buildNumber: parsed.buildNumber,
        builtAt: typeof parsed.builtAt === 'string' ? parsed.builtAt : '',
      };
    }
  } catch {
    // Fallback cleanly if build-info.json does not exist yet
  }
  return { buildNumber: 1, builtAt: '' };
}

const buildInfo = readBuildInfo();

module.exports = {
  apps: [
    {
      name: 'travellog',
      version: `build-${buildInfo.buildNumber}`,
      cwd: __dirname,
      script: path.resolve(__dirname, 'server.ts'),
      interpreter: 'node',
      node_args: '--import=tsx',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      time: true,
      merge_logs: true,
      max_memory_restart: '512M',
      env: {
        NODE_ENV: 'production',
        PORT: 3002,
        APP_BUILD_NUMBER: String(buildInfo.buildNumber),
        APP_BUILD_TIME: buildInfo.builtAt,
      },
      env_development: {
        NODE_ENV: 'development',
        PORT: 3002,
        APP_BUILD_NUMBER: String(buildInfo.buildNumber),
        APP_BUILD_TIME: buildInfo.builtAt,
      },
    },
  ],
};
