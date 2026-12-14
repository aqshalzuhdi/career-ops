# Altare U3 S3 Storage Setup (Phase 2)

Phase 2 synchronizes large/binary and document user files (`cv.md`, `resume*`, `cv-*`, `documents/`, `output/`, `reports/`, `jds/`, `writing-samples/`, `interview-prep/`) across VPS 1 and VPS 2 using **Altare U3** (S3-compatible object storage).

## 1. Create `.env.u3`

Copy `env.u3.example` to `.env.u3` on both VPS 1 and VPS 2:

```bash
cp env.u3.example .env.u3
```

Fill in your Altare U3 access key and secret key:

```env
U3_ENDPOINT=https://u3.altare.global
U3_REGION=auto
U3_BUCKET=career-asalmyid
U3_ACCESS_KEY_ID=your-access-key-id
U3_SECRET_ACCESS_KEY=your-secret-access-key
```

## 2. Install Dependencies & Migrate Existing Files

```bash
npm --prefix web install
npm run u3:migrate
```

Use `npm run u3:migrate -- --force` to overwrite remote objects even when size and timestamp match.

## 3. How Hybrid Sync Works

- **On Login / API Request (`auth-rbac.ts`)**: `syncUserFilesWithU3(username)` runs with a 30-second TTL per user, pulling newer/missing files from U3 and pushing newer local files to U3.
- **Real-Time Uploads & Edits**: Saving `cv.md` (`/api/cv`) or saving/deleting files in File Manager (`/api/fm`) immediately pushes or deletes the object in U3.
