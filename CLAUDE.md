# Project instructions

## Git workflow

1. **No new branches.** Never create feature branches or pull requests. Every commit goes straight to `main`.
2. **One remote.** Push every commit to `origin` = https://github.com/mmahesh09/Vyuham-.git:

   ```sh
   git checkout main
   git pull origin main
   git add <files>
   git commit -m "<message>"
   git push origin main
   ```

## Deployment (Vercel)

Every push to `main` must end up deployed on Vercel.

- Vercel project `vyuham` (https://vyuham-six.vercel.app), production branch `main`, Root Directory `frontend`.
- A push to `main` triggers a production deploy automatically. After pushing, confirm it went live:

  ```sh
  cd frontend
  vercel ls vyuham          # newest deployment should be Production / Ready
  vercel inspect <url> --wait
  ```

- If the automatic deploy failed, fix the cause, commit and push to `main` again. To retry an existing deployment, run from `frontend/` (where `.vercel/project.json` lives):

  ```sh
  cd frontend
  vercel redeploy <deployment-url> --target production
  ```

- Never run `vercel deploy` from the repo root: it would upload `frontend/.env.local` and `backend/dev.db`. `vercel deploy --prod` from `frontend/` also fails ("Root Directory frontend does not exist"), so deploy by pushing to `main`.
- Vercel ships only the frontend; the backend is not deployed there.
