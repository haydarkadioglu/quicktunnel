const vscode = require('vscode');
const { spawn } = require('child_process');
const fs = require('fs');
const https = require('https');
const path = require('path');

let tunnelProcess;
let currentUrl;
let currentPort;
let statusBarItem;
let outputChannel;
let outputBuffer = '';
let extensionContext;
let urlDetectionTimer;
let tunnelViewProvider;

function activate(context) {
  extensionContext = context;
  outputChannel = vscode.window.createOutputChannel('Quick Cloudflare Tunnel');
  statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusBarItem.command = 'quickCloudflareTunnel.status';
  updateStatusBar();

  tunnelViewProvider = new QuickTunnelViewProvider(context.extensionUri);

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider('quickTunnelView', tunnelViewProvider),
    outputChannel,
    statusBarItem,
    vscode.commands.registerCommand('quickCloudflareTunnel.start', startTunnel),
    vscode.commands.registerCommand('quickCloudflareTunnel.stop', stopTunnel),
    vscode.commands.registerCommand('quickCloudflareTunnel.status', showStatus)
  );
}

class QuickTunnelViewProvider {
  constructor(extensionUri) {
    this._extensionUri = extensionUri;
    this._view = undefined;
  }

  resolveWebviewView(webviewView) {
    this._view = webviewView;
    webviewView.webview.options = { enableScripts: true };
    webviewView.webview.html = this._getHtmlForWebview();
    this.postState();

    webviewView.onDidDispose(() => {
      this._view = undefined;
    });

    webviewView.webview.onDidReceiveMessage((message) => {
      switch (message.command) {
        case 'toggle':
          if (tunnelProcess) {
            vscode.commands.executeCommand('quickCloudflareTunnel.stop');
          } else {
            vscode.commands.executeCommand('quickCloudflareTunnel.start', message.port);
          }
          break;
        case 'openUrl':
          if (currentUrl) {
            vscode.env.openExternal(vscode.Uri.parse(currentUrl));
          }
          break;
        case 'copyUrl':
          if (currentUrl) {
            vscode.env.clipboard.writeText(currentUrl);
          }
          break;
      }
    });
  }

  postState(state = 'idle') {
    if (!this._view) {
      return;
    }

    const running = Boolean(tunnelProcess);
    const activeState = running ? (state === 'starting' ? 'starting' : 'running') : 'idle';
    const port = currentPort ? String(currentPort) : '5173';
    const qrUrl = currentUrl
      ? `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(currentUrl)}`
      : undefined;

    this._view.webview.postMessage({
      type: 'state',
      state: activeState,
      running,
      port,
      url: currentUrl,
      qrUrl
    });
  }

  _getHtmlForWebview() {
    return `
      <!DOCTYPE html>
      <html lang="en">
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <style>
          body { 
            padding: 15px; 
            font-family: var(--vscode-font-family); 
            color: var(--vscode-foreground); 
          }
          h2 { 
            font-size: 14px; 
            margin-bottom: 20px; 
            font-weight: 600; 
            color: var(--vscode-editor-foreground);
            text-transform: uppercase;
            letter-spacing: 0.5px;
            opacity: 0.8;
          }
          .form-group { margin-bottom: 15px; }
          label { 
            display: block; 
            margin-bottom: 6px; 
            font-size: 12px; 
            font-weight: 600; 
          }
          input[type="text"] {
            width: 100%;
            box-sizing: border-box;
            padding: 6px 8px;
            border: 1px solid var(--vscode-input-border, transparent);
            background: var(--vscode-input-background);
            color: var(--vscode-input-foreground);
            border-radius: 2px;
            outline: none;
            font-family: var(--vscode-font-family);
          }
          input[type="text"]:focus { 
            border-color: var(--vscode-focusBorder); 
          }
          .btn {
            width: 100%;
            padding: 10px;
            margin-bottom: 10px;
            background: var(--vscode-button-background);
            color: var(--vscode-button-foreground);
            border: none;
            cursor: pointer;
            border-radius: 2px;
            font-weight: 600;
            font-size: 12px;
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 6px;
          }
          .btn.stop {
            background: var(--vscode-inputValidation-errorBackground, #5a1d1d);
            color: var(--vscode-button-foreground);
          }
          .btn:hover { background: var(--vscode-button-hoverBackground); }
          .btn.stop:hover { background: var(--vscode-inputValidation-errorBorder, #7a2b2b); }
          .status-box {
            margin-top: 20px;
            padding: 10px;
            background: var(--vscode-editorWidget-background);
            border: 1px solid var(--vscode-widget-border);
            border-radius: 4px;
            font-size: 12px;
            text-align: center;
          }
          .link-card {
            margin-top: 16px;
            padding: 12px;
            border: 1px solid var(--vscode-widget-border);
            border-radius: 6px;
            background: var(--vscode-editorWidget-background);
            display: none;
          }
          .link-card.show {
            display: block;
          }
          .link-title {
            font-size: 11px;
            text-transform: uppercase;
            letter-spacing: 0.4px;
            opacity: 0.8;
            margin-bottom: 8px;
          }
          .url {
            font-size: 12px;
            word-break: break-all;
            margin-bottom: 10px;
          }
          .qr-wrap {
            display: flex;
            justify-content: center;
            margin-bottom: 10px;
          }
          .qr-wrap img {
            width: 140px;
            height: 140px;
            border-radius: 6px;
            border: 1px solid var(--vscode-widget-border);
            background: #fff;
          }
          .link-actions {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 8px;
          }
          .mini-btn {
            border: 1px solid var(--vscode-button-border, transparent);
            background: var(--vscode-button-secondaryBackground);
            color: var(--vscode-button-secondaryForeground);
            border-radius: 4px;
            padding: 6px 8px;
            cursor: pointer;
            font-size: 12px;
          }
          .mini-btn:hover {
            background: var(--vscode-button-secondaryHoverBackground);
          }
        </style>
      </head>
      <body>
        <h2>Cloudflare Tunnel</h2>
        
        <div class="form-group">
          <label>Local Port</label>
          <input type="text" id="portInput" placeholder="e.g. 5173" value="5173" />
        </div>

        <button id="toggleBtn" class="btn" onclick="toggleTunnel()">Start Tunnel</button>

        <div class="status-box">
          <span id="statusText">Configure port and start to securely expose localhost.</span>
        </div>

        <div id="linkCard" class="link-card">
          <div class="link-title">Public URL</div>
          <div id="urlText" class="url"></div>
          <div class="qr-wrap">
            <img id="qrImage" alt="Tunnel QR code" />
          </div>
          <div class="link-actions">
            <button class="mini-btn" onclick="openUrl()">Open</button>
            <button class="mini-btn" onclick="copyUrl()">Copy</button>
          </div>
        </div>

        <script>
          const vscode = acquireVsCodeApi();
          const toggleBtn = document.getElementById('toggleBtn');
          const statusText = document.getElementById('statusText');
          const portInput = document.getElementById('portInput');
          const linkCard = document.getElementById('linkCard');
          const urlText = document.getElementById('urlText');
          const qrImage = document.getElementById('qrImage');
          
          function toggleTunnel() {
            const port = portInput.value;
            vscode.postMessage({ command: 'toggle', port: port });
          }

          function openUrl() {
            vscode.postMessage({ command: 'openUrl' });
          }

          function copyUrl() {
            vscode.postMessage({ command: 'copyUrl' });
          }

          window.addEventListener('message', (event) => {
            const message = event.data;
            if (!message || message.type !== 'state') {
              return;
            }

            portInput.value = message.port || portInput.value;

            if (message.running) {
              toggleBtn.textContent = 'Stop Tunnel';
              toggleBtn.classList.add('stop');
            } else {
              toggleBtn.textContent = 'Start Tunnel';
              toggleBtn.classList.remove('stop');
            }

            if (message.state === 'starting') {
              statusText.textContent = 'Starting tunnel... waiting for public URL.';
            } else if (message.state === 'running') {
              statusText.textContent = 'Tunnel is live. Share the URL or scan the QR code.';
            } else {
              statusText.textContent = 'Configure port and start to securely expose localhost.';
            }

            if (message.url && message.qrUrl) {
              urlText.textContent = message.url;
              qrImage.src = message.qrUrl;
              linkCard.classList.add('show');
            } else {
              urlText.textContent = '';
              qrImage.removeAttribute('src');
              linkCard.classList.remove('show');
            }
          });
        </script>
      </body>
      </html>
    `;
  }
}

async function startTunnel(portArg) {
  if (tunnelProcess) {
    const choice = await vscode.window.showWarningMessage(
      `A tunnel is already running for port ${currentPort}.`,
      'Show URL',
      'Restart',
      'Cancel'
    );

    if (choice === 'Show URL') {
      await copyOrShowUrl();
      return;
    }

    if (choice !== 'Restart') {
      return;
    }

    stopTunnelProcess();
  }

  const config = vscode.workspace.getConfiguration('quickCloudflareTunnel');
  const defaultPort = String(config.get('defaultPort', 5173));
  const protocol = config.get('protocol', 'http2');

  let portValue = portArg;
  if (!portValue) {
    portValue = await vscode.window.showInputBox({
      title: 'Start Cloudflare Quick Tunnel',
      prompt: 'Enter the local port your dev server is running on.',
      placeHolder: '5173',
      value: defaultPort,
      validateInput(value) {
        const port = Number(value);
        if (!Number.isInteger(port) || port < 1 || port > 65535) {
          return 'Port must be a number between 1 and 65535.';
        }
        return undefined;
      }
    });
  }

  if (!portValue) {
    return;
  }

  const normalizedPort = String(portValue).trim();
  const parsedPort = Number(normalizedPort);
  if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
    vscode.window.showErrorMessage('Port must be a number between 1 and 65535.');
    return;
  }

  const port = parsedPort;
  const args = ['tunnel'];

  if (protocol !== 'auto') {
    args.push('--protocol', protocol);
  }

  args.push('--http-host-header', 'localhost');
  args.push('--url', `http://localhost:${port}`);
  const cloudflaredPath = await ensureCloudflared();

  if (!cloudflaredPath) {
    return;
  }

  currentUrl = undefined;
  currentPort = port;
  outputBuffer = '';
  outputChannel.clear();
  outputChannel.appendLine(`Starting Cloudflare Quick Tunnel for http://localhost:${port}...`);
  outputChannel.appendLine(`${cloudflaredPath} ${args.join(' ')}`);
  outputChannel.show(true);

  tunnelProcess = spawn(cloudflaredPath, args, {
    windowsHide: true
  });

  tunnelProcess.stdout.on('data', (data) => handleTunnelOutput(data));
  tunnelProcess.stderr.on('data', (data) => handleTunnelOutput(data));
  tunnelProcess.on('error', (error) => {
    outputChannel.appendLine(`Failed to start cloudflared: ${error.message}`);
    vscode.window.showErrorMessage(
      'Could not start cloudflared. Install Cloudflare Tunnel and make sure cloudflared is available in PATH.',
      'Open Install Docs'
    ).then((choice) => {
      if (choice === 'Open Install Docs') {
        vscode.env.openExternal(vscode.Uri.parse('https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/'));
      }
    });
    clearTunnelState();
  });
  tunnelProcess.on('close', (code) => {
    outputChannel.appendLine(`Tunnel process exited with code ${code}.`);
    clearTunnelState();
  });

  updateStatusBar('starting');
  startUrlDetectionTimer();
  vscode.window.showInformationMessage(`Opening Cloudflare Quick Tunnel for localhost:${port}...`);
}

async function ensureCloudflared() {
  if (await canRunCloudflared('cloudflared')) {
    return 'cloudflared';
  }

  const localPath = getLocalCloudflaredPath();
  if (localPath && await fileExists(localPath) && await canRunCloudflared(localPath)) {
    return localPath;
  }

  const downloadInfo = getCloudflaredDownloadInfo();
  if (!downloadInfo) {
    vscode.window.showErrorMessage(
      `Automatic cloudflared download is not supported on ${process.platform}/${process.arch}. Install cloudflared manually and try again.`,
      'Open Install Docs'
    ).then((choice) => {
      if (choice === 'Open Install Docs') {
        vscode.env.openExternal(vscode.Uri.parse('https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/'));
      }
    });
    return undefined;
  }

  const choice = await vscode.window.showWarningMessage(
    'cloudflared was not found. Download it now from the official Cloudflare GitHub release?',
    'Download cloudflared',
    'Open Install Docs',
    'Cancel'
  );

  if (choice === 'Open Install Docs') {
    await vscode.env.openExternal(vscode.Uri.parse('https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/'));
    return undefined;
  }

  if (choice !== 'Download cloudflared') {
    return undefined;
  }

  try {
    await vscode.window.withProgress({
      location: vscode.ProgressLocation.Notification,
      title: 'Downloading cloudflared',
      cancellable: false
    }, async (progress) => {
      progress.report({ message: downloadInfo.assetName });
      await fs.promises.mkdir(path.dirname(localPath), { recursive: true });
      await downloadFile(downloadInfo.url, localPath);

      if (process.platform !== 'win32') {
        await fs.promises.chmod(localPath, 0o755);
      }
    });

    if (await canRunCloudflared(localPath)) {
      outputChannel.appendLine(`Downloaded cloudflared to ${localPath}`);
      return localPath;
    }

    vscode.window.showErrorMessage('cloudflared was downloaded, but it could not be executed.');
  } catch (error) {
    outputChannel.appendLine(`Failed to download cloudflared: ${error.message}`);
    vscode.window.showErrorMessage(`Failed to download cloudflared: ${error.message}`);
  }

  return undefined;
}

function getCloudflaredDownloadInfo() {
  const baseUrl = 'https://github.com/cloudflare/cloudflared/releases/latest/download';
  const platform = process.platform;
  const arch = process.arch;

  if (platform === 'win32') {
    const assetName = arch === 'ia32' ? 'cloudflared-windows-386.exe' : 'cloudflared-windows-amd64.exe';
    return {
      assetName,
      url: `${baseUrl}/${assetName}`
    };
  }

  if (platform === 'linux') {
    let assetName;

    if (arch === 'x64') {
      assetName = 'cloudflared-linux-amd64';
    } else if (arch === 'arm64') {
      assetName = 'cloudflared-linux-arm64';
    } else if (arch === 'arm') {
      assetName = 'cloudflared-linux-arm';
    }

    if (assetName) {
      return {
        assetName,
        url: `${baseUrl}/${assetName}`
      };
    }
  }

  return undefined;
}

function getLocalCloudflaredPath() {
  if (!extensionContext) {
    return undefined;
  }

  return path.join(
    extensionContext.globalStorageUri.fsPath,
    'bin',
    process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared'
  );
}

function canRunCloudflared(command) {
  return new Promise((resolve) => {
    const child = spawn(command, ['--version'], {
      windowsHide: true
    });
    let settled = false;
    const timeout = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill();
        resolve(false);
      }
    }, 5000);

    child.on('error', () => {
      if (!settled) {
        settled = true;
        clearTimeout(timeout);
        resolve(false);
      }
    });

    child.on('close', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timeout);
        resolve(code === 0);
      }
    });
  });
}

function downloadFile(url, destination) {
  return new Promise((resolve, reject) => {
    const request = https.get(url, (response) => {
      if ([301, 302, 303, 307, 308].includes(response.statusCode)) {
        response.resume();
        downloadFile(response.headers.location, destination).then(resolve, reject);
        return;
      }

      if (response.statusCode !== 200) {
        response.resume();
        reject(new Error(`Download failed with HTTP ${response.statusCode}`));
        return;
      }

      const file = fs.createWriteStream(destination, { mode: 0o755 });
      response.pipe(file);
      file.on('finish', () => {
        file.close(resolve);
      });
      file.on('error', reject);
    });

    request.on('error', reject);
  });
}

async function fileExists(filePath) {
  try {
    await fs.promises.access(filePath, fs.constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

function handleTunnelOutput(data) {
  const text = data.toString();
  outputBuffer += text;
  outputChannel.append(text);

  const url = findPublicUrl(outputBuffer);
  if (!url || currentUrl === url) {
    return;
  }

  currentUrl = url;
  stopUrlDetectionTimer();
  updateStatusBar('running');
  vscode.env.clipboard.writeText(url);
  const autoOpen = vscode.workspace.getConfiguration('quickCloudflareTunnel').get('autoOpen', false);

  if (autoOpen) {
    vscode.env.openExternal(vscode.Uri.parse(url));
  }

  vscode.window.showInformationMessage(`Tunnel ready: ${url}`, 'Open', 'Copy').then((choice) => {
    if (choice === 'Open') {
      vscode.env.openExternal(vscode.Uri.parse(url));
    }

    if (choice === 'Copy') {
      vscode.env.clipboard.writeText(url);
    }
  });
}

function findPublicUrl(text) {
  const matches = text.match(/https:\/\/[^\s'"]+/g);
  if (!matches) {
    return undefined;
  }

  const url = matches.find((candidate) => candidate.includes('trycloudflare.com'));
  return url ? url.replace(/[),.;]+$/, '') : undefined;
}

function startUrlDetectionTimer() {
  stopUrlDetectionTimer();
  urlDetectionTimer = setTimeout(() => {
    if (tunnelProcess && !currentUrl) {
      vscode.window.showWarningMessage(
        'Cloudflare tunnel is still starting, but no public URL was detected yet.',
        'Show Logs',
        'Use QUIC'
      ).then((choice) => {
        if (choice === 'Show Logs') {
          outputChannel.show(true);
        }

        if (choice === 'Use QUIC') {
          vscode.workspace.getConfiguration('quickCloudflareTunnel').update('protocol', 'quic', vscode.ConfigurationTarget.Global);
          vscode.window.showInformationMessage('Protocol set to QUIC. Restart the tunnel to try again.');
        }
      });
    }
  }, 20000);
}

function stopUrlDetectionTimer() {
  if (urlDetectionTimer) {
    clearTimeout(urlDetectionTimer);
    urlDetectionTimer = undefined;
  }
}

async function stopTunnel() {
  if (!tunnelProcess) {
    vscode.window.showInformationMessage('No active tunnel.');
    return;
  }

  stopTunnelProcess();
  vscode.window.showInformationMessage('Tunnel stopped.');
}

function stopTunnelProcess() {
  if (!tunnelProcess) {
    return;
  }

  const processToStop = tunnelProcess;
  tunnelProcess = undefined;

  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(processToStop.pid), '/f', '/t'], {
      windowsHide: true
    });
  } else {
    processToStop.kill('SIGTERM');
  }

  clearTunnelState();
}

async function showStatus() {
  if (!tunnelProcess) {
    vscode.window.showInformationMessage('Quick Tunnel is not running.');
    return;
  }

  await copyOrShowUrl();
}

async function copyOrShowUrl() {
  if (!currentUrl) {
    vscode.window.showInformationMessage(`Tunnel for port ${currentPort} is starting. Check the Quick Cloudflare Tunnel output.`);
    outputChannel.show(true);
    return;
  }

  const choice = await vscode.window.showInformationMessage(
    `Tunnel: ${currentUrl}`,
    'Open',
    'Copy',
    'Show Logs'
  );

  if (choice === 'Open') {
    await vscode.env.openExternal(vscode.Uri.parse(currentUrl));
  }

  if (choice === 'Copy') {
    await vscode.env.clipboard.writeText(currentUrl);
  }

  if (choice === 'Show Logs') {
    outputChannel.show(true);
  }
}

function clearTunnelState() {
  tunnelProcess = undefined;
  currentUrl = undefined;
  currentPort = undefined;
  outputBuffer = '';
  stopUrlDetectionTimer();
  updateStatusBar();
}

function updateStatusBar(state) {
  if (!statusBarItem) {
    return;
  }

  if (state === 'starting') {
    statusBarItem.text = '$(radio-tower) Tunnel starting';
    statusBarItem.tooltip = `Cloudflare Quick Tunnel is starting for port ${currentPort}`;
    statusBarItem.command = 'quickCloudflareTunnel.status';
    statusBarItem.show();
    tunnelViewProvider?.postState('starting');
    return;
  }

  if (state === 'running') {
    statusBarItem.text = `$(radio-tower) Tunnel ${currentPort}`;
    statusBarItem.tooltip = currentUrl || `Cloudflare Quick Tunnel is running for port ${currentPort}`;
    statusBarItem.command = 'quickCloudflareTunnel.status';
    statusBarItem.show();
    tunnelViewProvider?.postState('running');
    return;
  }

  statusBarItem.text = '$(radio-tower) Start Tunnel';
  statusBarItem.tooltip = 'Start a Cloudflare Quick Tunnel';
  statusBarItem.command = 'quickCloudflareTunnel.start';
  statusBarItem.show();
  tunnelViewProvider?.postState('idle');
}

function deactivate() {
  stopTunnelProcess();
}

module.exports = {
  activate,
  deactivate
};
