# What Omni keeps, and for how long

Last updated: 2027-01-01

Agents write a lot: every tool result, every retry, every log line. Omni cleans up by itself, 30 seconds after it starts and then every hour. What stays depends on the **profile**. You choose one for the whole Omni, and an app can choose another one for a single session.

```bash
omni storage                      # what Omni uses now, and what it freed
omni storage profiles             # the profiles, explained
omni storage use editor           # choose one
omni storage apply --dry-run      # what a clean-up would free now
```

## Profiles

| Profile | Made for | What stays | Size, if `complete` needs 100 GB |
| --- | --- | --- | ---: |
| **`agent`** (default) | Agents that work on their own and keep long conversations | Today stays complete. After 1 day, long tool output keeps its start and end. After 3 days, one short line per tool call. After 7 days, every prompt and answer, plus one line per turn such as "14 commands, 3 edits". Finished subagents and jobs are deleted after 7 days | **4 GB** |
| **`editor`** | Apps where a person works in the session and scrolls back, such as a code editor | Everything, exactly as it was, for 2 weeks. After that, long tool output keeps its start and end | **12 GB** |
| **`ephemeral`** | Many short sessions that nobody comes back to: a chat on a website, a bot, a build job | After 1 hour, prompts, answers and one line per turn. Deleted after 30 days, finished subagents and jobs after 1 day | **1 GB** |
| **`complete`** | Audits and debugging | Everything. Older history is only compressed | **100 GB** |

The sizes are for a year of the same work, worked out from 26 days of a real server with 1,095 sessions. What is recent stays whole, so the share is larger at first: after one month, `agent` needs 22 GB, `editor` 91 GB and `ephemeral` 12 GB where `complete` needs 100 GB.

Prompts and answers stay in every profile, with their pictures and attached files, except where the table says "deleted".

## What is cleaned in every profile

- **Conversations that no session uses any more.** Claude Code, Codex and the others save their own copy of every conversation. A failed try, a changed folder or a switch to another account used to leave that copy behind for good. On the measured server, this was three quarters of everything. Omni now deletes them, also those from earlier versions.
- **Logs** of Omni and of the providers: 3 days and 50 MB together (`ephemeral` 1 day and 20 MB, `complete` 30 days and 500 MB).
- **Old versions of Codex**, a day after a newer one came and once nothing runs from them.
- **Pictures** that no session names any more.

Omni touches only its own folder, and in it only what it or its providers made. Your own `~/.claude`, `~/.codex` and so on stay as they are. Sessions from Omni 0.x stay too: Omni 2 cannot open them, and `omni storage` shows how much they take.

## Provider copies

A provider needs its copy to go on quickly. Omni has the whole conversation itself and can give it back at any time, so the copy is only worth keeping for a while: 1 day after the last turn with `agent`, 30 days with `editor`, not at all with `ephemeral`, always with `complete`.

When you go on after that, the next turn takes a little longer once, because the model reads the history again. It sees earlier tool calls as text, and its own hidden reasoning is gone. One thing older versions of the Codex plugin never gave to Omni: a picture that a tool returned together with text. It goes with the copy. The plugin from 2.6.0 on passes it on.

## Archive a session

```bash
omni session archive <id>                 # compressed now, and its provider copies go
omni session archive <id> --level talk    # and cut to prompts and answers right away
omni session unarchive <id>
```

Archived sessions stay in the list and can be read. `agent` cuts them to prompts and answers after 1 day, `editor` shortens long tool output after 7 days, `ephemeral` cuts them right away, and `complete` only compresses them. A new message takes a session out of the archive. What was cut stays cut.

## Delete a session

`omni session delete <id>` deletes the history, its pictures, its words in the request list, and the conversation at every provider it ever used. If a provider cannot be reached, the command says so and Omni tries again every day. A fork is a session of its own and stays.

## For apps

Say what a session is for when you start it, in `_meta.omni.storage` of `session/new`:

```json
{ "storage": { "role": "subagent", "profile": "editor", "pin": false } }
```

| Value | Meaning |
| --- | --- |
| `role` | `main` (default), `subagent` or `job`. The last two count as finished once they go quiet, so they shrink sooner |
| `profile` | A profile for this session only |
| `pin` | Never shrink this session, and keep the provider's copy |

An unknown name is an error, so that a typing mistake does not cost a history.

| Request | Does |
| --- | --- |
| `_omni/sessions/archive` `{sessionId, level?}` | Archives, and answers with `freedBytes` |
| `_omni/sessions/unarchive` `{sessionId}` | Takes it out again |
| `_omni/sessions/storage` `{sessionId, storage}` | Changes `role`, `profile` or `pin` later |
| `_omni/sessions/delete` `{sessionId, everywhere?}` | Deletes. With `everywhere: true` it waits for the providers and lists in `notDeleted` what one still has |
| `_omni/storage/get` | Sizes, settings, the profiles with their descriptions, the last clean-up |
| `_omni/storage/set` `{config}` | Replaces the settings |
| `_omni/storage/apply` `{dryRun?, past?}` | Cleans up now |
| `_omni/storage/unpack` `{sessionId?}` | Writes packed sessions as plain files again |

`initialize` answers `archive: true` and `storageProfiles: true` in `_meta.omni` if Omni can do this. `_omni/sessions/list` shows `storage` for sessions that have a setting. The TypeScript SDK has a method for each.

Event numbers never change. A cut history has gaps in its numbers, and long texts have a line that says how much was cut.

## Settings

`~/.omni/storage.toml`. Every line is optional and changes one value of the profile:

```toml
profile = "agent"
max_total = "20GB"        # shrink sooner, oldest first, until everything fits
apply_to_past = false     # sessions from before the first clean-up keep every detail

[history]                 # counted from each event
packed_after = "1d"
trimmed_after = "1d"
steps_after = "3d"
talk_after = "7d"
summary_after = "never"
deleted_after = "never"

[finished]                # subagents and jobs, counted from their last event
deleted_after = "7d"

[archived]                # counted from when a session was archived
talk_after = "1d"

[provider_copies]
keep = "1d"               # "0": as soon as the provider's program ends. "forever": always

[logs]
keep = "3d"
max_size = "50MB"
```

Times are `90m`, `3h`, `1d`, `2w` or `never`. While the file has a mistake, Omni cuts nothing and `omni storage` says what is wrong.

The levels, each on the same 719 MB of real history:

| Level | What is left | Size |
| --- | --- | ---: |
| `packed` | Everything, compressed | 30% |
| `trimmed` | Long tool texts keep their first and last 1,000 bytes. No reasoning | 6% |
| `steps` | Per tool call its name, a short input, and whether it worked | 1.8% |
| `talk` | Prompts and answers with their pictures and files, one line per turn | 0.7% |
| `summary` | The first request and the last answer | 0.05% |
| `deleted` | Nothing | 0 |

## Updating from 2.5 or older

The first clean-up runs 30 seconds after the new Omni starts, and works through everything old in one go. To keep every detail, write `profile = "complete"` or `apply_to_past = false` into `storage.toml` **before** you update. Conversations that no session uses go in any case.

An Omni older than 2.6.0 cannot read the compressed part of a session and shows only its newest part. Before you go back, stop Omni and run `omni storage unpack` with the new version.

Omni does the cleaning itself, so it also works with the plugins you have. New versions of them stop some files from being written at all: `omni add codex` and so on.

## How it works

- `sessions/<id>.jsonl` has the newest part of a session, as before. `sessions/<id>.jsonl.zst` has the older part. Both together are the history.
- A session is cut only between two turns, never while it runs, and never in a part that a provider has not seen yet. If you pin it or choose another profile while a clean-up runs, that counts at once.
- The new file is written completely before it replaces the old one, so a crash loses nothing.
- `provider-copies.json` lists every conversation that Omni has opened with a provider. `storage-state.json` has the result of the last clean-up.
- `[storage]` in a plugin's `plugin.toml` names its files. See [plugins](../plugins/README.md).
