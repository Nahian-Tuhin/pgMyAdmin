# pgMyAdmin

A phpMyAdmin-like web interface for **PostgreSQL**.

If you moved from MySQL to PostgreSQL and miss phpMyAdmin, this is for you: the same tabs, the table list in the sidebar, double-click editing, quick export and import. It is built on [Adminer](https://www.adminer.org/), so there is nothing to compile and no database of its own to set up. Copy the folder, start PHP, log in.

> pgMyAdmin is meant for your own computer, or for a server you reach through an SSH tunnel. **Do not put it on a public address.** See [Security](#security).

## Features

**Browse and edit data**
- Double-click a cell to edit it. Enter saves, Esc cancels, the page does not reload.
- Edit, Copy and Delete buttons on every row, and the same actions for all ticked rows
- Search ("contains" ignores letter case), sort, choose columns, set the number of rows

**Tables and databases**
- Sidebar with all databases. The arrows show or hide their tables without leaving the page.
- Filter tables by name in the sidebar and in the table list
- Browse, Structure, Search, Insert, Empty and Drop next to every table
- Select all, then Empty or Drop. You see the names of the tables before you confirm.
- Create databases, tables, views, indexes, foreign keys, triggers, functions and types
- SQL editor with history, and a diagram of the tables

**Export**
- **Quick:** the whole table, schema or server in one file
- **Custom:** choose the tables, structure or data, and DROP + CREATE
- SQL, CSV and TSV, optionally compressed with gzip
- Extensions such as PostGIS are exported as `CREATE EXTENSION`

**Import**
- Drop a file on the page: `.sql`, `.csv` or `.tsv`, also as `.gz`
- Plain SQL files made by `pg_dump` work too. The custom format (`pg_dump -Fc`) does not, use `pg_restore` for it.
- A CSV file is added to a table, or creates a new one with detected column types
- Wrong or too big files are reported before the upload

**Several servers**
- Save local and remote servers and switch between them in the sidebar
- Require SSL for a server
- The list is kept only in your browser, and passwords are not saved in it

## Requirements

| | |
|---|---|
| PHP | 8.0 or newer, tested with 8.4 |
| PHP extension | `pgsql` or `pdo_pgsql` |
| Optional PHP extension | `zlib`, for `.gz` files |
| PostgreSQL | 10 or newer recommended, tested with 18 |
| Browser | A current Chrome, Edge, Firefox or Safari |

Composer, Node.js and a build step are not needed.

## Setup on your computer

### 1. Install PHP

**macOS** with [Homebrew](https://brew.sh/):

```bash
brew install php
```

**Ubuntu or Debian:**

```bash
sudo apt install php-cli php-pgsql
```

**Windows:** download PHP from [windows.php.net](https://windows.php.net/download/), copy `php.ini-development` to `php.ini`, and remove the `;` before `extension_dir = "ext"` and `extension=pgsql`.

### 2. Check the PostgreSQL extension

```bash
php -m
```

The list must contain `pgsql` or `pdo_pgsql`.

### 3. Download pgMyAdmin

```bash
git clone https://github.com/YOUR-USERNAME/pgmyadmin.git
cd pgmyadmin
```

### 4. Start it

```bash
php -d upload_max_filesize=200M -d post_max_size=200M -S 127.0.0.1:8090
```

The two `-d` options allow importing files up to 200 MB. Keep the terminal open, and press Ctrl+C to stop.

### 5. Log in

Open <http://localhost:8090> and fill in:

| Field | Example |
|---|---|
| Server | `localhost`, or `localhost:5433` for another port |
| Username | `postgres` |
| Password | The password of the PostgreSQL user |
| Database | Optional |

To keep the server for next time, click **Add server** on the same page.

### Laravel Herd or Valet

You can use a `.test` address instead of steps 4 and 5. Run this in the folder:

```bash
herd link pgmyadmin
```

With Valet, use `valet link pgmyadmin`. Then open <http://pgmyadmin.test>.

## Remote databases

### Database on a remote server

You do not need to install pgMyAdmin on the server. Open an SSH tunnel from your computer and keep it running:

```bash
ssh -N -L 5433:127.0.0.1:5432 user@your-server
```

Then log in to the server `127.0.0.1:5433`. PostgreSQL stays closed to the internet, and SSH encrypts the connection.

If you connect directly instead, tick **Require SSL** when you add the server. This encrypts the connection but does not verify the server's certificate.

### pgMyAdmin on the server

1. Do steps 1 to 4 on the server. Keep the address `127.0.0.1`, not `0.0.0.0`.
2. Open a tunnel from your computer:

   ```bash
   ssh -N -L 8090:127.0.0.1:8090 user@your-server
   ```

3. Open <http://localhost:8090> on your computer.

## Security

This tool can read, change and delete everything its PostgreSQL user can.

- **Login works only from the same computer.** The `login-ip` plugin refuses other IP addresses. It also accepts empty passwords, for local databases that do not use one.
- **Only local names are accepted:** `localhost`, `*.localhost`, `*.test`, `127.x.x.x` and `[::1]`. This stops websites from reaching the tool through your browser (DNS rebinding). The list is `HOSTS` in `adminer-plugins/pma.php`.
- **Do not put it behind a reverse proxy.** Visitors could look like local users.
- **Use a strong password** and a normal PostgreSQL user on servers, not the `postgres` superuser.

Found a security problem? Please report it privately to the repository owner, not in a public issue.

## Known limits

- If an SQL import stops on an error, the statements before it stay applied.
- Export recreates a unique constraint as a unique index. It enforces the same rule, but for exact backups use `pg_dump`.
- Export of a database includes only the open schema. For all schemas, click the database name in the top bar first, then Export.
- An auto-increment table whose name contains both `'` and `"` cannot be imported from an SQL export.
- Results in the SQL tab cannot be edited by double-click.

## Troubleshooting

| Problem | Solution |
|---|---|
| "Open pgMyAdmin as localhost…" | Use `localhost` or `127.0.0.1` in the address, or read [Security](#security). |
| Message about missing PHP extensions | Install or enable `pgsql`, then restart PHP. |
| "password authentication failed" | Check the username and password with `psql -h localhost -U postgres`. |
| "Connection refused" | PostgreSQL is not running, or uses another port. Add the port, e.g. `localhost:5433`. |
| "server does not support SSL, but SSL was required" | Untick **Require SSL** for a local server, or turn SSL on in PostgreSQL. |
| The file is too big to import | Raise `upload_max_filesize` and `post_max_size`, or compress the file to `.gz`. |

## Project files

| Path | What it is |
|---|---|
| `index.php` | Adminer 6.3.4, unmodified |
| `adminer.css` | The theme |
| `adminer-plugins/pma.php`, `pma.js` | The code of this project |
| `adminer-plugins/login-ip.php`, `tables-filter.php`, `import-csv.php` | Official Adminer plugins, unmodified |
| `pma-img/` | Icons from phpMyAdmin |

**To update Adminer:** replace `index.php` with a newer version from [adminer.org](https://www.adminer.org/), and update the three official plugins too. The theme and `pma.js` depend on Adminer's HTML, so check the main pages afterwards.

## Contributing

Issues and pull requests are welcome. Please keep `index.php` and the official plugins unmodified, and put changes into `pma.php`, `pma.js` or `adminer.css`. For a bug, include your PHP and PostgreSQL versions and the steps to repeat it.

## License and credits

Licensed under the [GNU General Public License, version 2](LICENSE).

- [Adminer](https://www.adminer.org/) and its plugins by Jakub Vrána, Apache License 2.0 or GPL 2
- Icons from [phpMyAdmin](https://www.phpmyadmin.net/), GPL 2

This is an independent project. It is not affiliated with or endorsed by phpMyAdmin, Adminer or PostgreSQL.
