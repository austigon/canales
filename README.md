# Canales

Plays a list of YouTube livestreams and switches between them on a timer. The stream fills the window; everything else is in a sidebar you can hide.

```bash
npm start        # then open http://localhost:8095
```

It needs Node 20 or later and nothing else, so there's no `npm install`. `PORT=8096 npm start` uses another port. Don't open `index.html` from disk: YouTube's player won't run there.

## Using it

- **Add:** paste a link in the box under the list. It's checked with YouTube, and you get an error if it's malformed or isn't live. Channel links such as `youtube.com/@NASA` work too, and follow the channel to its next stream.
- **Play:** click a stream to switch to it.
- **Reorder:** drag a row up or down. By keyboard, focus the ⋮⋮ grip and use the arrow keys.
- **Remove:** ×.
- **Switching:** *in order*, *shuffled* (everything once before any repeat) or *stay on one*, and how long each stream stays up (5 seconds at the least).
- **Sidebar:** the small tab on the left edge, or S. F is fullscreen and N is next. Keys go to YouTube's player after you click on the video, until you click the sidebar or its tab.
- **Sound:** starts off on each visit, because browsers block autoplay with sound.

Each stream is checked again just before it's shown. One that has ended is marked in the list and skipped. The list and settings are saved in the browser.

## How it works

- `server.js` serves `public/` to this computer only, and answers `/api/check?url=…`.
- `youtube.js` reads the link and the YouTube page behind it. There's no API key. It relies on data inside YouTube's pages, so if every link starts failing, look there first.
- `public/app.js` has the list, the timer and YouTube's embedded player.
- `npm test` checks the link and page reading, without a network.

## License

[MIT](LICENSE)
