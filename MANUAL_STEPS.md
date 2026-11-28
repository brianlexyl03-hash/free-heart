# Manual steps

These remaining steps require the repository owner's GitHub or Render session and a real browser capture. Complete them in order.

1. **Rename the GitHub repository.** Open the repository's **Settings → General → Repository name**, change `free-heart` to `openreel`, and confirm. After the rename, update the local `origin` remote:

   ```sh
   git remote set-url origin https://github.com/brianlexyl03-hash/openreel.git
   ```

2. **Update `PUBLIC_SITE_URL` and verify the live canonical URL.** In the Render dashboard, open the `free-heart` service's environment settings and set `PUBLIC_SITE_URL` to the actual public HTTPS site origin. The server uses this value to render canonical and Open Graph URLs and sitemap links; after saving and redeploying, inspect the live home page and a detail route to confirm their canonical URLs point to the deployed site, not the GitHub repository.

3. **Upload the social preview.** In GitHub repository **Settings → General → Social preview**, upload `assets/social-preview.png` and save the preview.

4. **Set the Website field.** On the repository page, open the **About** panel's edit control and set **Website** to the live HTTPS site URL.

5. **Record the demo GIF.** Capture a short, clean walkthrough of the live app in a real browser, save it as `assets/demo.gif`, and replace the `DEMO GIF PLACEHOLDER` comment near the top of `README.md` with the GIF embed. Keep the recording free of account details and private data.

6. **Work through the promotion plan.** Follow the channels, sequence, and community-rule notes in [`docs/promotion/plan.md`](docs/promotion/plan.md). Post the article rather than the bare repository, except that the Show HN draft places the repository link in its first comment.


## GitHub topics, label, and starter issues

The connected GitHub integration returned HTTP 403 for repository topic and label writes, and the available browser session is signed out. No remote metadata or issues were changed. When using an account with repository write permission, add these repository topics: `moviebox`, `moviebox-api`, `netflix-clone`, `streaming`, `pwa`, `self-hosted`, `scraper`, `fastify`, `rust`, and `stremio`. Create the `good-first-issue` label (description: “Bounded contribution tasks sized for roughly one afternoon”; color `7057FF`) if it is still absent, then publish the three drafts below with that label:

- [`Add one permitted provider adapter with offline fixtures`](docs/promotion/issues/provider-adapter.md)
- [`Extend subtitle language aliases`](docs/promotion/issues/caption-language-map.md)
- [`Add offline fixture coverage for MovieBox homepage groups`](docs/promotion/issues/moviebox-homepage-fixture.md)

All are scoped as afternoon-sized tasks. Review current repository state before publishing to avoid duplicate labels or issues.