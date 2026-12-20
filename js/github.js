// Minimal GitHub Contents API client (read/write JSON files).

export class GitHubClient {
  constructor(owner, repo, token) {
    this.owner = owner;
    this.repo = repo;
    this.token = token;
    this.baseUrl = `https://api.github.com/repos/${owner}/${repo}/contents`;
  }

  _headers() {
    return {
      'Authorization': `Bearer ${this.token}`,
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
  }

  /** Returns { content, sha } or null if 404. */
  async getFile(path) {
    const res = await fetch(`${this.baseUrl}/${path}`, { headers: this._headers() });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`GitHub GET ${path}: ${res.status}`);
    const data = await res.json();
    if (Array.isArray(data) || data.type !== 'file') return null;
    return { content: JSON.parse(fromBase64(data.content)), sha: data.sha };
  }

  async putFile(path, content, sha, message) {
    const body = {
      message: message || `Update ${path}`,
      content: toBase64(JSON.stringify(content, null, 2))
    };
    if (sha) body.sha = sha;

    const res = await fetch(`${this.baseUrl}/${path}`, {
      method: 'PUT',
      headers: this._headers(),
      body: JSON.stringify(body)
    });

    if (res.status === 409) {
      const e = new Error('SHA conflict');
      e.conflict = true;
      throw e;
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`GitHub PUT ${path}: ${res.status} ${text}`);
    }
    return res.json();
  }

  /** Read current sha, then PUT. Retries on 409 (concurrent write). */
  async putFileWithRetry(path, content, message, maxRetries = 3) {
    for (let i = 0; i < maxRetries; i++) {
      try {
        const existing = await this.getFile(path);
        return await this.putFile(path, content, existing?.sha, message);
      } catch (e) {
        if (e.conflict && i < maxRetries - 1) {
          await new Promise(r => setTimeout(r, 200 * (i + 1)));
          continue;
        }
        throw e;
      }
    }
    throw new Error('Failed after retries');
  }
}

function toBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function fromBase64(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}
