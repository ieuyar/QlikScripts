# Task Reload Table

A Qlik Sense extension for **Qlik Sense Enterprise on Windows (client-managed)**:
a table with a **Reload** button on every row. The button starts the QMC reload
task whose ID is in that row and shows its progress until it finishes.

Useful for an admin or "report status" sheet: list your apps (or the QVDs they
read), show when each was last reloaded, and let users refresh the one they need
without opening the QMC.

| Row state | Button |
|---|---|
| Task ID present | **Reload** |
| First click | **Are you sure?** (click again within 4 seconds) |
| Running | Queued → Running (yellow, spinning icon) |
| Finished | **Finished 10:33** (green) |
| Failed / aborted | **Failed 10:33** (red) |
| No valid task ID | **No task** (disabled) |

## Install

1. Download [`dist/TaskReloadTable.zip`](dist/TaskReloadTable.zip).
2. QMC → **Extensions** → **Import** → select the zip.
3. In a sheet, open **Custom objects** and add **Task Reload Table**.

## Set up

1. Add your **dimensions** and **measures** as in a normal table.
2. Add a column that returns the **reload task ID** for the row. A measure such
   as `=Only([TASK ID])` works best: if a row has more than one task, `Only()`
   returns nothing and the row shows **No task** instead of starting the wrong one.
3. Under **Reload button → Task ID column**, enter that column's field name or label (for example `KOK TASK ID`). Because the column is found by name, adding or moving columns does not break the buttons. A column number still works for older objects.
   With a number, dimensions are counted first, then measures (e.g. 4 dimensions + 2 measures:
   the second measure is column 6). The column is hidden by default.

Getting task IDs into your data model: load `/qrs/task/full` through the
`monitor_apps_REST_app` connection that ships with the monitoring apps. Each task
has an `id` and a child `app` object with the app ID.

### Starting tasks through the Task Start Service

By default the browser starts tasks through the QRS API with the user's own rights,
which needs Update on the task and is refused for some users (for example Analyzer
users). For those cases the [Task Start Service](service/README.md) runs on the Qlik
server, checks the user's session and read access, and starts the task as a service
account. Set **Reload button → Start tasks** to *Through the Task Start Service*.

### Single button mode

To reload one fixed task with a single button (for example the app's own reload
task), set **Reload button → Mode** to *Single button* and enter the task ID under
**Task ID (single button mode)**. No dimensions are needed. The button fills the
object and has the same confirmation, status monitoring and QMC status as the
table buttons. The extension never writes to the object in analysis mode, so it
also works in published apps without "Access denied" messages.

### Options

| Option | Default | |
|---|---|---|
| Start tasks | Directly | Directly through QRS, or through the Task Start Service (URL default `https://{host}:9445`) |
| Mode | table | Table with a button per row, or a single button for one fixed task |
| Task ID column | empty (no buttons) | Field name or column label holding the task ID; a number (1 = first column) also works |
| Hide the task ID column | on | |
| Button column header | empty | |
| Button label | language default | |
| Button column position | right | right / left |
| Ask for confirmation | on | Click twice to start |
| Monitor task status | on | Polls the task status every 2 seconds (needs only read access to the task) |
| Show runs started in QMC or by a schedule | on | Reads the last execution of every task on screen from QRS (one request, every 15 seconds by default, min. 10, paused while the browser tab is hidden). While a task runs, its button is disabled and shows the status and start time; afterwards it shows the result and end time. The tooltip shows the last run. Tasks the user cannot read are left as they are |
| QMC status refresh | 15 s | |
| Refresh button | on | Icon in the button column header that reads the task statuses from QMC immediately |
| Select on dimension cell click | on | Same as a native table |
| Language of button texts | English | English / Türkçe |

### Presentation

The **Presentation** section works like the styling options of the native table.
Everything starts from the current look, and header and row text follow the app
theme until you switch them to *Custom*.

| Group | Options |
|---|---|
| Object | Border (colour, width), corner radius and shadow around the whole object, title included |
| Header | Theme default or custom: font size, text colour, background colour, bold. Text alignment |
| Rows | Theme default or custom: font size, text colour. Row height (compact / medium / spacious), alternating row colour, hover colour, grid lines (horizontal / both / none) and their colour |
| Columns | Width: auto (fill the object), fit to content, or fixed px per column (e.g. `200,150,120` in visible column order). Text wrapping: on wraps headers and cells onto more lines in narrow columns; off keeps one line and ends with "…" |
| Button | Minimum width. Default or custom colours for hover / confirm, running, finished and failed |

Colour pickers offer the theme palette and a custom colour. Cell colour
expressions always win over the alternating row and hover colours.

**Colours and text style:** every dimension and measure has a *Background colour
expression*, a *Text colour expression* and a *Text style expression*, each with the
normal fx expression editor, e.g.
`=If(Today() - Floor([Last reload]) >= 3, RGB(248,215,218))`.
The text style expression returns `<B>` (bold), `<I>` (italic) or `<U>` (underline),
combinable, e.g. `='<B>'` or `=If([Status] = 'Failed', '<B><I>')`.

**Sorting:** click a column header (ascending → descending → original). Empty
values always stay at the bottom. The chosen sort is remembered per user in the
browser, so it survives page refreshes and reloads. The default order comes from the *Sorting*
section.

**Column width:** drag the right edge of a column header, as in the native table.
In analysis mode the widths last for the session; in edit mode they are saved in
the object (*Columns → Column width* becomes *Fixed*). Set it back to *Auto* to
reset.

**Search:** every dimension header has a search icon, as in the native table. It
lists all values of the field with their selection state (green selected, grey
excluded). Type to filter, click a value to toggle it, press **Enter** to select
all matches, **Esc** or click outside to close. For calculated dimensions it lists
the values in the table.

**Edit mode:** the table does not react to clicks while you edit the sheet (no
selections, sorting, search or reloads), so clicking it selects the object, as
with native objects.

## Security rules (required)

The buttons start tasks through the QRS API **with the logged-in user's own rights**.
Admins (RootAdmin) can do this out of the box, so the extension seems to work while
you test it yourself. **Normal users get "No access" or "Could not start (400/403)"
until they have the rights below.** Set these up before you roll the app out.

Starting a reload task through QRS needs more than rights on the task itself:

| Resource | Action | Why |
|---|---|---|
| The reload task (`ReloadTask_*`) | Read, Update | Read to see its status, Update to start it |
| The app the task reloads (`App_*`) | Update | A reload changes the app |
| The app's data connections (`DataConnection_*`) | Read | The reload uses them |

Rights on the task alone are not enough: without Update on the app and Read on the
data connections, QRS refuses the start (we saw 400 and 403) and does not log why.

### Recommended setup

Give the right to reload to selected users with a custom property, so it is
granted on purpose and can be checked in one place.

1. **Custom property:** QMC → Custom properties → Create new. Name
   `TaskReloadAccess`, resource type **Users**, value `Yes`. Set it on every user
   who may use the buttons.
2. **Three security rules** (QMC → Security rules → Create new, Advanced, context
   **Both in hub and QMC**):

| Name | Resource filter | Actions | Conditions |
|---|---|---|---|
| `TaskReload_Task` | `ReloadTask_*` | Read, Update | `user.@TaskReloadAccess="Yes" and resource.app.HasPrivilege("read")` |
| `TaskReload_App` | `App_*` | Update | `user.@TaskReloadAccess="Yes" and resource.stream.HasPrivilege("read")` |
| `TaskReload_DataConnection` | `DataConnection_*` | Read | `user.@TaskReloadAccess="Yes"` |

Adjust the conditions to your own access model:

- **`TaskReload_Task`** lets users start the tasks of apps they can open.
  `HasPrivilege("read")` reuses your existing app rules, so it stays in step with them.
- **`TaskReload_App`**: if your app rules go further than stream access, for example
  custom properties on apps, use the same condition here. Then users can update
  only the apps they can open.
- **Upstream task chains:** if buttons start chain roots whose apps users cannot open
  (for example QVD generator apps in their own stream), add those apps to the first
  two rules, e.g. `or resource.app.stream.name="QVD Generators"` in `TaskReload_Task`
  and `or resource.stream.name="QVD Generators"` in `TaskReload_App`.
- If a start is still refused, widen one step at a time: first add **Create** to the
  three rules, then `App.Object_*` with Read to the resource filter of
  `TaskReload_App`.

**Licenses:** test with the license type your users have. Users with an Analyzer
license may be refused task starts regardless of rules. Professional users work
with the rules above.

**Test before rollout:** use QMC → Audit to check that a test user has Read and
Update on a task and Update on its app. Then log in as that user and press a button.
What the button says:

| Button shows | Meaning |
|---|---|
| Running → Finished | Works |
| No access | 403: a right is missing (task, app or data connection) |
| Task not found | 404: the user cannot read the task at all |
| Could not start (400) | QRS refused the start. Usually the same missing rights as above |
| Could not start (0) | The request did not reach QRS (network, proxy) |

If you do not want to give users these rights at all, use the
[Task Start Service](service/README.md): it starts tasks on the users' behalf, and
users then only need Read on the tasks.

## Limits

- The table's own data only changes when the app it sits in is reloaded. A
  finished task turns the button green, but reload times shown in the table stay
  the same until this app reloads.
- Client-managed only. Qlik Cloud has no QMC tasks; there, use a native button
  with an *Execute automation* action instead.
- Up to 15 dimensions, 10 measures and 5,000 rows.


## License

MIT, see [LICENSE.md](LICENSE.md).
