# Azure

This app runs on Azure Container Apps as `reaa`: https://reaa.lemonfield-c4c1d145.centralindia.azurecontainerapps.io

## How a change goes live

1. Push to `main`.
2. `.github/workflows/azure.yml` builds the image and uploads it to
   `purvashared82aaf9d4.azurecr.io/reaa`.
3. [RishabhWDB/purva-platform](https://github.com/RishabhWDB/purva-platform) deploys it,
   usually within 5-15 minutes, and checks it's healthy. If it isn't, the previous version
   stays live.

## Files

| File | What |
|---|---|
| `.github/workflows/azure.yml` | Builds and uploads the image |
| `deploy/Dockerfile` | How the image is built |
| `deploy/redirect-host.cjs` | Used inside the image (see the comment at its top) |
| `deploy/azure-deploy.conf` | Names and IDs the workflows read |

## Changing settings

Environment variables, secrets, size and number of copies are managed by the platform
owner, not from this repo. Ask them for any change.

The setup scripts that used to live in `deploy/` were removed on 2026-11-23; they are in
this repo's git history.
