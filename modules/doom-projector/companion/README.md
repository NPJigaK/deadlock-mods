# Local projector server

This development prototype runs Chocolate Doom and Freedoom in headless Microsoft Edge on the same PC using Node.js 22 or newer. It serves 400 × 300 JPEG frames to Panorama inside Deadlock. The DMM package uses the embedded DoomGeneric engine described in the main README. [DMM installation](../README.md#install-and-play)

Stage the browser prototype assets, then run `node companion/serve.mjs` from `modules/doom-projector`. The headless browser starts Freedoom E1M1 without audio. [Browser asset setup](../web/README.md#doom-host)

- Check `http://127.0.0.1:18676/status` for readiness. `ready` becomes `true` when a game frame arrives.
- Fetch `http://127.0.0.1:18676/frame.jpg?t=1` for an image. Change `t` to fetch the next frame.
- Append `&seq=1&action=forward` to the image URL to send input from Deadlock. Increase `seq` for each action while the server is running. Repeated requests with the same sequence number apply the action once.
- Supported actions are `forward`, `back`, `left`, `right`, `strafe-left`, `strafe-right`, `fire`, and `use`. Each action sends a short keypress. Use `start` to check that the server accepts requests.
- Press Ctrl+C in the server terminal to stop it.
