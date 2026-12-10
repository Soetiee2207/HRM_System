import crypto from 'node:crypto';

interface ServiceAccountKey {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

export interface GDriveAuthConfig {
  folderId: string;
  // Option A: OAuth2 (dùng cho Gmail cá nhân / My Drive)
  clientId?: string;
  clientSecret?: string;
  refreshToken?: string;
  // Option B: Service Account (dùng cho Google Workspace Shared Drive)
  serviceAccountJson?: string;
}

function base64Url(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function parseServiceAccount(raw: string): ServiceAccountKey {
  let jsonStr = raw.trim();
  if (!jsonStr.startsWith('{')) {
    jsonStr = Buffer.from(jsonStr, 'base64').toString('utf8');
  }
  const parsed = JSON.parse(jsonStr) as Partial<ServiceAccountKey>;
  if (!parsed.client_email || !parsed.private_key) {
    throw new Error('GDRIVE_SERVICE_ACCOUNT_JSON thiếu client_email hoặc private_key.');
  }
  return {
    client_email: parsed.client_email,
    private_key: parsed.private_key,
    token_uri: parsed.token_uri ?? 'https://oauth2.googleapis.com/token',
  };
}

async function getAccessTokenViaOAuth(params: {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}): Promise<string> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: params.clientId,
      client_secret: params.clientSecret,
      refresh_token: params.refreshToken,
      grant_type: 'refresh_token',
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Google Drive OAuth refresh thất bại (${res.status}): ${errText}`);
  }

  const json = (await res.json()) as { access_token?: string };
  if (!json.access_token) {
    throw new Error('Google Drive OAuth response thiếu access_token.');
  }
  return json.access_token;
}

async function getAccessTokenViaServiceAccount(rawSa: string): Promise<string> {
  const sa = parseServiceAccount(rawSa);
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64Url(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/drive.file',
      aud: sa.token_uri,
      exp: nowSec + 3600,
      iat: nowSec,
    })
  );
  const signingInput = `${header}.${claim}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  const signature = base64Url(signer.sign(sa.private_key));
  const assertion = `${signingInput}.${signature}`;

  const res = await fetch(sa.token_uri ?? 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Không lấy được Google Drive access token (${res.status}): ${errText}`);
  }

  const json = (await res.json()) as { access_token: string };
  return json.access_token;
}

export async function resolveGDriveAccessToken(cfg: GDriveAuthConfig): Promise<string> {
  if (cfg.clientId && cfg.clientSecret && cfg.refreshToken) {
    return getAccessTokenViaOAuth({
      clientId: cfg.clientId,
      clientSecret: cfg.clientSecret,
      refreshToken: cfg.refreshToken,
    });
  }
  if (cfg.serviceAccountJson) {
    return getAccessTokenViaServiceAccount(cfg.serviceAccountJson);
  }
  throw new Error(
    'Thiếu thông tin xác thực Google Drive (cần GDRIVE_CLIENT_ID/SECRET/REFRESH_TOKEN hoặc GDRIVE_SERVICE_ACCOUNT_JSON).'
  );
}

export async function uploadBackupToGoogleDrive(
  params: GDriveAuthConfig & {
    filename: string;
    contentType: string;
    buffer: Buffer;
    retentionDays?: number;
  }
): Promise<{ fileId: string; deletedOldCount: number }> {
  const token = await resolveGDriveAccessToken(params);
  const boundary = `hrm_backup_${crypto.randomUUID()}`;

  const metadataPart = JSON.stringify({
    name: params.filename,
    parents: [params.folderId],
  });

  const head = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadataPart}\r\n` +
      `--${boundary}\r\nContent-Type: ${params.contentType}\r\n\r\n`,
    'utf8'
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  const multipartBody = Buffer.concat([head, params.buffer, tail]);

  const uploadRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name&supportsAllDrives=true',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
        'Content-Length': String(multipartBody.length),
      },
      body: multipartBody,
    }
  );

  if (!uploadRes.ok) {
    const errText = await uploadRes.text();
    throw new Error(`Upload Google Drive thất bại (${uploadRes.status}): ${errText}`);
  }

  const uploaded = (await uploadRes.json()) as { id: string; name: string };
  let deletedOldCount = 0;

  const retentionDays = params.retentionDays ?? 30;
  if (retentionDays > 0) {
    const cutoffIso = new Date(Date.now() - retentionDays * 86400_000).toISOString();
    const q = encodeURIComponent(
      `'${params.folderId}' in parents and name contains 'HRM_BACKUP_' and trashed = false and createdTime < '${cutoffIso}'`
    );
    const listRes = await fetch(
      `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,createdTime)&pageSize=100&supportsAllDrives=true&includeItemsFromAllDrives=true`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (listRes.ok) {
      const listed = (await listRes.json()) as { files?: Array<{ id: string }> };
      for (const oldFile of listed.files ?? []) {
        const delRes = await fetch(
          `https://www.googleapis.com/drive/v3/files/${oldFile.id}?supportsAllDrives=true`,
          {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${token}` },
          }
        );
        if (delRes.ok) deletedOldCount += 1;
      }
    }
  }

  return { fileId: uploaded.id, deletedOldCount };
}
