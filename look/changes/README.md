# Changes to the look that were meant

The look check ([docs/TESTING.md](../../docs/TESTING.md) §5.3) fails a pull request when a screen changes and the pull request does not say it meant to. This folder is where it says so.

Add one file per change, in the pull request that makes it:

```
# The arcade goes back to the stage-and-shelf look (asked for Dec 24)
/
/arcade
```

- A line starting with `#` says what changed and who asked. At least one is required.
- Every other line is a page path as the app has it. `*` stands for any run of characters: `/room/*`, `/admin/*`.
- An email is `mail/<its name in the email catalogue>`, or `mail/*` for the layout all of them share.
- A flow's screens answer to the page they start from: `/start` covers every step of first run.
- A change to something every page has (the top bar, the tab bar, a shared font or color) is `*`. Say so plainly in the `#` line, because it excuses every screen: the report still shows each one, before and after.

Only files a pull request adds or edits count for it. A file already on `main` excuses nothing, so old files are history and can be deleted at any time.

Did not mean the change? Then the check has done its job. Fix the page; do not add a file.
