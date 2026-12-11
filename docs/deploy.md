# Deploying Trace

- **Code**: https://github.com/rs8793-ux/trace (branch `main`).
- **Live app with AI**: https://trace-rs8793.fly.dev — the server and the built app on one Fly.io machine (`Dockerfile`, `fly.toml`). It sleeps when idle and wakes on the next visit.
- **GitHub Pages**: https://rs8793-ux.github.io/trace/ — a static copy (3 samples, no AI). When the Fly app answers, the page forwards visitors there. Publish with `npm run deploy:pages`.

## Public mode (`TRACE_PUBLIC=1` on Fly)
- Everyone can browse every work, run the lessons and open finished teardowns and 3D.
- What costs money has daily limits (`fly.toml` `[env]`): new analyses, Look inside, building 3D, and a per-visitor cap.
- Deleting, restoring, saving, moving anchors, importing models and rebuilding from the drawing are owner-only.
- The owner opens `https://trace-rs8793.fly.dev/owner?token=<TRACE_OWNER_TOKEN>` once per browser; a cookie then lifts every limit.

## Keys (Fly secrets, set by the owner, never in git)
`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `TRIPO_API_KEY`, `TRACE_OWNER_TOKEN`, optional `ANTHROPIC_MODEL`.

```
~/.fly/bin/fly secrets set TRIPO_API_KEY=… --app trace-rs8793
```

## Updating the live app
1. `npm run build` (the image serves `dist/`).
2. Only for a fresh volume: the works on this computer are packed into `deploy/fly/works-snapshot.tar.gz` (`trace.db` + `uploads/`). They are unpacked only when the volume has no `data/trace.db` yet; later deploys keep what is on the volume.
3. `~/.fly/bin/fly deploy --app trace-rs8793`.
