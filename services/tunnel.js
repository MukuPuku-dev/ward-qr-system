const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const FIREBASE_REDIRECT_DIR = path.join(__dirname, '..', 'firebase-redirect');
const FIREBASE_LIVE_JSON = path.join(FIREBASE_REDIRECT_DIR, 'public', 'live.json');
const DEFAULT_FIREBASE_PROJECT = 'ward-qr';

let tunnelProc = null;
let firebaseSyncProc = null;
let tunnelState = {
  running: false,
  starting: false,
  publicUrl: null,
  permanentUrl: `https://${DEFAULT_FIREBASE_PROJECT}.web.app`,
  firebaseProject: DEFAULT_FIREBASE_PROJECT,
  firebaseSynced: false,
  firebaseSyncing: false,
  error: null,
  mode: 'quick' // 'quick' (trycloudflare.com) or 'named' (permanent token)
};

function syncFirebaseRedirect(uploadUrl, projectId = DEFAULT_FIREBASE_PROJECT, onChange = () => {}) {
  const proj = String(projectId || DEFAULT_FIREBASE_PROJECT).trim();
  if (!proj || !fs.existsSync(FIREBASE_REDIRECT_DIR)) return;
  try {
    fs.mkdirSync(path.dirname(FIREBASE_LIVE_JSON), { recursive: true });
    fs.writeFileSync(
      FIREBASE_LIVE_JSON,
      JSON.stringify({ uploadUrl: uploadUrl || '', updatedAt: new Date().toISOString() }, null, 2) + '\n',
      'utf8'
    );
  } catch (err) {
    console.warn('[Firebase Redirect] Failed to write live.json:', err.message);
    return;
  }

  if (firebaseSyncProc) {
    try { firebaseSyncProc.kill(); } catch {}
    firebaseSyncProc = null;
  }

  tunnelState.firebaseProject = proj;
  tunnelState.permanentUrl = `https://${proj}.web.app`;
  tunnelState.firebaseSyncing = true;
  tunnelState.firebaseSynced = false;
  onChange(getTunnelStatus());

  const cmd = process.platform === 'win32' ? 'firebase.cmd' : 'firebase';
  try {
    firebaseSyncProc = spawn(cmd, ['deploy', '--only', 'hosting', '--project', proj], {
      cwd: FIREBASE_REDIRECT_DIR,
      windowsHide: true,
      shell: process.platform === 'win32',
      stdio: ['ignore', 'pipe', 'pipe']
    });
    firebaseSyncProc.on('exit', (code) => {
      firebaseSyncProc = null;
      tunnelState.firebaseSyncing = false;
      tunnelState.firebaseSynced = code === 0 && Boolean(uploadUrl);
      if (code === 0) {
        console.log(`[Firebase Redirect] Synced https://${proj}.web.app -> ${uploadUrl || '(offline)'}`);
      } else {
        console.warn(`[Firebase Redirect] Deploy exited with code ${code}`);
      }
      onChange(getTunnelStatus());
    });
    firebaseSyncProc.on('error', (err) => {
      firebaseSyncProc = null;
      tunnelState.firebaseSyncing = false;
      tunnelState.firebaseSynced = false;
      console.warn('[Firebase Redirect] Spawn error:', err.message);
      onChange(getTunnelStatus());
    });
  } catch (err) {
    tunnelState.firebaseSyncing = false;
    console.warn('[Firebase Redirect] Error:', err.message);
    onChange(getTunnelStatus());
  }
}

function findCloudflaredExe() {
  const candidates = [
    path.join(os.homedir(), 'scoop', 'shims', 'cloudflared.exe'),
    path.join(os.homedir(), 'scoop', 'apps', 'cloudflared', 'current', 'cloudflared.exe'),
    'C:\\Program Files (x86)\\cloudflared\\cloudflared.exe',
    'C:\\Program Files\\cloudflared\\cloudflared.exe',
    'cloudflared'
  ];
  for (const c of candidates) {
    if (c === 'cloudflared') return c;
    if (fs.existsSync(c)) return c;
  }
  return 'cloudflared';
}

function getTunnelStatus() {
  return { ...tunnelState };
}

function stopTunnel(onChange = () => {}) {
  if (tunnelProc) {
    try {
      tunnelProc.kill();
    } catch {}
    tunnelProc = null;
  }
  const proj = tunnelState.firebaseProject || DEFAULT_FIREBASE_PROJECT;
  tunnelState = {
    running: false,
    starting: false,
    publicUrl: null,
    permanentUrl: `https://${proj}.web.app`,
    firebaseProject: proj,
    firebaseSynced: false,
    firebaseSyncing: false,
    error: null,
    mode: 'quick'
  };
  syncFirebaseRedirect('', proj, onChange);
  return getTunnelStatus();
}

function startTunnel({ port = 3847, token = '', customPublicUrl = '', onChange = () => {} } = {}) {
  if (tunnelProc && (tunnelState.running || tunnelState.starting)) {
    return Promise.resolve(getTunnelStatus());
  }

  const exe = findCloudflaredExe();
  const isNamed = Boolean(token && token.trim());
  const args = isNamed
    ? ['tunnel', '--no-autoupdate', 'run', '--token', token.trim()]
    : ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port}`];

  tunnelState = {
    running: false,
    starting: true,
    publicUrl: isNamed && customPublicUrl ? customPublicUrl.trim().replace(/\/+$/, '') : null,
    error: null,
    mode: isNamed ? 'named' : 'quick'
  };
  onChange(getTunnelStatus());

  return new Promise((resolve) => {
    let settled = false;
    const finish = (st) => {
      if (settled) return;
      settled = true;
      resolve(st);
    };

    try {
      tunnelProc = spawn(exe, args, {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      });
    } catch (err) {
      tunnelState = { running: false, starting: false, publicUrl: null, error: `Could not start cloudflared: ${err.message}`, mode: 'quick' };
      onChange(getTunnelStatus());
      return finish(getTunnelStatus());
    }

    const handleChunk = (buf) => {
      const text = String(buf || '');
      if (isNamed) {
        if (/Registered tunnel connection/i.test(text)) {
          tunnelState.running = true;
          tunnelState.starting = false;
          tunnelState.error = null;
          onChange(getTunnelStatus());
          finish(getTunnelStatus());
        }
        return;
      }
      const m = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
      if (m && !tunnelState.publicUrl) {
        tunnelState.publicUrl = m[0];
        tunnelState.running = true;
        tunnelState.starting = false;
        tunnelState.error = null;
        onChange(getTunnelStatus());
        syncFirebaseRedirect(`${m[0]}/upload`, tunnelState.firebaseProject || DEFAULT_FIREBASE_PROJECT, onChange);
        finish(getTunnelStatus());
      }
    };

    tunnelProc.stdout.on('data', handleChunk);
    tunnelProc.stderr.on('data', handleChunk);

    tunnelProc.on('error', (err) => {
      tunnelProc = null;
      tunnelState = {
        running: false,
        starting: false,
        publicUrl: null,
        error: err.code === 'ENOENT'
          ? 'cloudflared is not installed. Run "scoop install cloudflared" to enable public QR.'
          : err.message,
        mode: 'quick'
      };
      onChange(getTunnelStatus());
      finish(getTunnelStatus());
    });

    tunnelProc.on('exit', (code) => {
      tunnelProc = null;
      const wasStarting = tunnelState.starting;
      tunnelState = {
        running: false,
        starting: false,
        publicUrl: null,
        error: wasStarting ? `cloudflared exited with code ${code}` : null,
        mode: 'quick'
      };
      onChange(getTunnelStatus());
      finish(getTunnelStatus());
    });

    setTimeout(() => {
      if (!settled) {
        tunnelState.starting = false;
        if (!tunnelState.running) {
          tunnelState.error = 'Timed out waiting for Cloudflare Tunnel URL. Check internet connection.';
        }
        onChange(getTunnelStatus());
        finish(getTunnelStatus());
      }
    }, 25000);
  });
}

process.on('exit', () => {
  if (tunnelProc) {
    try { tunnelProc.kill(); } catch {}
  }
});

module.exports = {
  startTunnel,
  stopTunnel,
  getTunnelStatus
};
