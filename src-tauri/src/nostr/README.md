# nostr (inlined)

Inlined from `tauri-plugin-nostrnative` (calendar + profile + keys + messages
slices only). Registered as an in-app Tauri plugin under the `"nostrnative"`
identifier so the frontend `invoke("plugin:nostrnative|<cmd>")` calls keep
working unchanged.

To re-extract: move this directory back into a standalone crate, re-add the
upstream `permissions/` directory and `build.rs`, restore feature gates
(`#[cfg(feature = "...")]`) on the modules and command handlers, and rewrite
`crate::nostr::` paths back to `crate::`. See the git history of the upstream
`nostrnative` project (https://github.com/nostrnative/tauri-plugin-nostrnative)
for the original layout.
