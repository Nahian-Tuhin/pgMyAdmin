# pgMyAdmin

A phpMyAdmin-like web interface for **PostgreSQL**, built on [Adminer](https://www.adminer.org/).

![Editing a cell: the stock changes from 0 to 35 and is saved without reloading the page](docs/edit.gif)

| Browse | Tables |
|---|---|
| ![A table with search, sort and row actions](docs/browse.jpg) | ![The list of tables with an action menu for each one](docs/tables.jpg) |
| **Search** | **Sort** |
| ![Searching for CO in all columns, with the matches highlighted](docs/search.jpg) | ![Products sorted by price, the highest first](docs/sort.jpg) |

## Features

- **Edit in place:** double-click a cell, press Enter to save. Also works in the results of a simple `SELECT`.
- **Browse:** search, sort, choose columns, and edit, copy or delete one or many rows
- **Tables:** filter by name, and empty or drop many at once
- **Structure:** create databases, tables, views, indexes, foreign keys, triggers, functions and types
- **SQL editor** with history, and a diagram of the tables
- **Export** a table, a schema, a database or the whole server to SQL, CSV or TSV, with optional gzip
- **Import** SQL (including plain `pg_dump` files), CSV and TSV by drag and drop. If an SQL import fails, everything is undone.
- **Saved servers:** switch between local and remote servers. Passwords are not saved in the list.

## Requirements

- PHP 8.0 or newer with the `pgsql` or `pdo_pgsql` extension (`zlib` for `.gz` files)
- A PostgreSQL server, local or remote, version 10 or newer
- A current version of Chrome, Edge, Firefox or Safari

Tested with PHP 8.2 and 8.4, and PostgreSQL 18. pgAdmin, Composer and Node.js are not needed.

## Setup

**1. Install PHP**

macOS, with [Homebrew](https://brew.sh/):

```bash
brew install php
```

Ubuntu or Debian:

```bash
sudo apt install php-cli php-pgsql
```

Windows: download PHP from [windows.php.net](https://windows.php.net/download/), copy `php.ini-development` to `php.ini`, and remove the `;` before `extension_dir = "ext"` and `extension=pgsql`.

**2. Install PostgreSQL**

Skip this step if you already have a PostgreSQL server, on this computer or a remote one.

macOS:

```bash
brew install postgresql@18
brew services start postgresql@18
```

Your username is your macOS username, with an empty password.

Ubuntu or Debian (the second command sets the password of the user `postgres`):

```bash
sudo apt install postgresql
sudo -u postgres psql -c '\password postgres'
```

Windows: use the [installer](https://www.postgresql.org/download/windows/). It asks you to choose the password of the user `postgres`.

**3. Download pgMyAdmin**

```bash
git clone https://github.com/Nahian-Tuhin/pgMyAdmin.git
cd pgMyAdmin
```

**4. Start it**

```bash
php -d upload_max_filesize=200M -d post_max_size=200M -S 127.0.0.1:8090
```

**5. Log in**

Open <http://localhost:8090> and enter `localhost` as the server (or `localhost:5433` for another port), and your PostgreSQL username and password. For a database on another computer, see [Remote servers](#remote-servers).

With Laravel Herd or Valet, you can run `herd link pgmyadmin` or `valet link pgmyadmin` in the folder instead of step 4, and open <http://pgmyadmin.test>.

## Remote servers

To manage a database on a remote server, open an SSH tunnel and log in to the server `127.0.0.1:5433`:

```bash
ssh -N -L 5433:127.0.0.1:5432 user@your-server
```

To run pgMyAdmin on the server itself, start it there as in step 4, open this tunnel, and visit <http://localhost:8090>:

```bash
ssh -N -L 8090:127.0.0.1:8090 user@your-server
```

If you connect without a tunnel, tick **Require SSL** when you save the server. It encrypts the connection but does not verify the server's certificate.

## Security

- **Do not put pgMyAdmin on a public address or behind a reverse proxy.** Use an SSH tunnel.
- Login works only from the same computer, and only through `localhost`, `*.localhost`, `*.test`, `127.x.x.x` or `[::1]`. The list is `HOSTS` in `adminer-plugins/pma.php`.
- PostgreSQL users without a password can log in too, so set a password on servers.

Please [report security problems privately](https://github.com/Nahian-Tuhin/pgMyAdmin/security/advisories/new).

## Troubleshooting

| Problem | Solution |
|---|---|
| Missing PHP extensions | Check that `php -m` lists `pgsql` or `pdo_pgsql`, then restart PHP. |
| The file is too big to import | Raise `upload_max_filesize` and `post_max_size`, or compress the file to `.gz`. |
| "This file switches databases" | Import it from the server page, without an open database. |
| A restored view cannot find a table in another schema | Back up databases whose schemas depend on each other with `pg_dump`. |

## Contributing

Issues and pull requests are welcome. `index.php` (Adminer 6.3.4) and the plugins `login-ip.php`, `tables-filter.php` and `import-csv.php` are unmodified originals. Please make changes in `pma.php`, `pma.js` or `adminer.css`.

## License

[GPL-2.0](LICENSE). Includes [Adminer](https://www.adminer.org/) and its plugins by Jakub Vrána (Apache-2.0 or GPL-2.0) and icons from [phpMyAdmin](https://www.phpmyadmin.net/) (GPL-2.0).

Not affiliated with phpMyAdmin, Adminer or PostgreSQL.
