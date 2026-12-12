# If this ever becomes a product (not today's goal)

Today's release gate is local usefulness for one editor. These are the things that would need decisions first.

- **Licences and weights.** SAM 2.1 is Apache-2.0 and safe to ship. ViTMatte's weights were trained on research-only data: replace or retrain, or ship without soft alpha. Recipes that call third-party effects can stay, since they only run when the buyer owns the effect. ffmpeg must be called as a separate program and its licence respected, or replaced.
- **Signing and updating.** CEP panels must be signed (ZXP) to load without debug mode; that needs a certificate. Adobe plans to switch CEP off by default in December 2028 and remove it in December 2029, so a public product should target UXP once it leaves beta in After Effects. The command registry and host commands were kept separate from the panel shell to make that port smaller.
- **Support matrix.** Only After Effects 17.5 on one Windows 11 machine has been tested. Each AE major version needs its own pass (several workarounds here are 17.5-specific: no layer ids, no project-dirty flag, project import not undoable). macOS would need a different folder-tab feature and sampler.
- **Model distribution.** About 2.7 GB of downloads and an NVIDIA GPU with 8 GB or more for the matte tool: needs an in-app downloader with consent, checksums and a CPU/low-VRAM story.
- **Privacy.** Nothing is uploaded today. Any cloud ranking or telemetry would need opt-in, a field list and a cost display, as the brief already requires.
- **Documentation and website.** The README walkthrough is the seed. A site, accounts, billing and branding were deliberately not started.
