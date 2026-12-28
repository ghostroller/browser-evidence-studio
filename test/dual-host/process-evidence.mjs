import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import path from 'node:path';

// Only request command lines for the launched roots and their descendants.
// Identifiers are validated before building numeric CIM predicates.
function windowsProcesses(roots) {
  const shell = path.join(
    process.env.SystemRoot ?? 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe',
  );
  const script = [
    "$ErrorActionPreference = 'Stop'",
    '[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)',
    '$seen = @{}',
    '$level = @(' + roots.join(',') + ')',
    "$key = 'ProcessId'",
    'while ($level.Count) {',
    '  $filter = ($level | ForEach-Object { "$key = $_" }) -join " OR "',
    '  $children = @(Get-CimInstance Win32_Process -Filter $filter -Property ProcessId,ParentProcessId,Name,CommandLine,CreationDate)',
    '  $level = @()',
    '  foreach ($p in $children) {',
    '    if ($seen.ContainsKey($p.ProcessId)) { continue }',
    '    if ($key -eq "ParentProcessId" -and $p.CreationDate -lt $seen[$p.ParentProcessId].created) { continue }',
    '    $seen[$p.ProcessId] = @{pid=$p.ProcessId;ppid=$p.ParentProcessId;command=$p.Name;args=$p.CommandLine;created=$p.CreationDate}',
    '    $level += $p.ProcessId',
    '  }',
    '  $key = "ParentProcessId"',
    '}',
    'ConvertTo-Json -InputObject @($seen.Values) -Compress',
  ].join('\n');
  return JSON.parse(
    execFileSync(shell, ['-NoProfile', '-NoLogo', '-NonInteractive', '-Command', script], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15000,
      maxBuffer: 4 * 1024 * 1024,
    }),
  );
}

export function ownedProcessTree(rootPids) {
  assert(rootPids.length && rootPids.every((pid) => Number.isSafeInteger(pid) && pid > 0));
  let processes;
  if (process.platform === 'win32') {
    processes = windowsProcesses(rootPids);
    // CIM can return a short-lived utility without a command line while it
    // exits. Reacquire a whole snapshot, never filter out the missing member.
    if (processes.some((p) => !p.command || !p.args)) {
      assertNoElectronDependency({ processes });
      processes = windowsProcesses(rootPids);
    }
  } else {
    const raw = execFileSync('ps', ['-eo', 'pid=,ppid=,comm=,args='], { encoding: 'utf8' });
    processes = raw.split('\n').flatMap((line) => {
      const match = line.trim().match(/^(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/);
      return match
        ? [{ pid: Number(match[1]), ppid: Number(match[2]), command: match[3], args: match[4] }]
        : [];
    });
  }
  assert(
    rootPids.every((pid) => processes.some((p) => p.pid === pid)),
    'Owned launcher is missing from the process snapshot',
  );
  const owned = new Set(rootPids);
  for (const pid of owned) for (const p of processes) if (p.ppid === pid) owned.add(p.pid);
  const members = processes.filter((p) => owned.has(p.pid));
  for (const p of members) {
    assert(
      p.command && typeof p.args === 'string' && p.args.length,
      `Incomplete process evidence for ${p.command ?? 'unknown'} (PID ${p.pid})`,
    );
  }
  return { capturedAt: new Date().toISOString(), roots: rootPids, processes: members };
}

export function assertNoElectronDependency(tree) {
  assert(tree.processes.length > 0, 'Owned process tree present');
  assert(
    tree.processes.every(
      (p) => !/\belectron(?:\.exe)?(?:\s|$|[\\/"'])/i.test(p.command + ' ' + p.args),
    ),
    'Owned Node launch must not spawn Electron',
  );
}
export function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    if (e.code === 'ESRCH') return false;
    throw e;
  }
}
export function chromiumRootIn(tree, storage) {
  const providers = tree.processes.filter(
    (p) => p.args.includes('--user-data-dir=') && !p.args.includes('--type='),
  );
  assert.equal(providers.length, 1, 'One dedicated provider browser process');
  const [provider] = providers;
  const flags = [
    ...provider.args.matchAll(
      /(?:^|\s)(?:"--user-data-dir=([^"]+)"|--user-data-dir="([^"]+)"|--user-data-dir=([^"\s]+))(?=\s|$)/g,
    ),
  ];
  assert.equal(flags.length, 1, 'Single profile directory argument');
  const [, quotedFlag, quotedValue, plain] = flags[0];
  const actual = quotedFlag ?? quotedValue ?? plain;
  assert(
    path.isAbsolute(actual) && path.relative(storage, actual) === '',
    'Chromium must use the exact registered synthetic profile',
  );
  return provider;
}
