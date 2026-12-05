#!/usr/bin/env node
import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';

/**
 * Maestro CLI 包装器：让 pnpm 脚本在 Windows / macOS / Linux 上都能找到 CLI。
 *
 * 查找顺序：MAESTRO_BIN → PATH → ~/.maestro/bin → C:\maestro\bin（Windows）。
 * 设置 MAESTRO_DEVICE 时会自动传入 --device，适配 MuMu 等非 emulator-* 序列号。
 */

function fromPath() {
  const result = spawnSync(
    process.platform === 'win32' ? 'where' : 'which',
    ['maestro'],
    {encoding: 'utf8'},
  );
  if (result.status !== 0) return undefined;
  return result.stdout
    .split(/\r?\n/)
    .map(line => line.trim())
    .find(Boolean);
}

function resolveMaestro() {
  const candidates = [
    process.env.MAESTRO_BIN,
    fromPath(),
    join(
      homedir(),
      '.maestro',
      'bin',
      process.platform === 'win32' ? 'maestro.bat' : 'maestro',
    ),
    process.platform === 'win32' ? 'C:\\maestro\\bin\\maestro.bat' : undefined,
  ];
  return candidates.find(candidate => candidate && existsSync(candidate));
}

const maestro = resolveMaestro();
if (!maestro) {
  console.error(
    [
      '找不到 Maestro CLI。',
      '请先安装：https://docs.maestro.dev/maestro-cli/how-to-install-maestro-cli',
      '或用 MAESTRO_BIN 指向可执行文件。',
    ].join('\n'),
  );
  process.exit(1);
}

const args = process.argv.slice(2);
if (process.env.MAESTRO_DEVICE) {
  args.unshift('--device', process.env.MAESTRO_DEVICE);
}

const command =
  process.platform === 'win32' && /\.(bat|cmd)$/i.test(maestro)
    ? `"${maestro}" ${args.map(argument => JSON.stringify(argument)).join(' ')}`
    : maestro;

const result = spawnSync(command, command === maestro ? args : [], {
  stdio: 'inherit',
  shell: command !== maestro,
  env: {
    ...process.env,
    MAESTRO_CLI_NO_ANALYTICS: '1',
    MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED: 'true',
    MAESTRO_DRIVER_STARTUP_TIMEOUT:
      process.env.MAESTRO_DRIVER_STARTUP_TIMEOUT ?? '60000',
  },
});

if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}
process.exit(result.status ?? 1);
