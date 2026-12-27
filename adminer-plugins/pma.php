<?php

/** phpMyAdmin-like tabs, double-click editing and per-row Copy / Delete */
class AdminerPma extends Adminer\Plugin {

	private static $icons = array(
		'Browse' => 'b_browse', 'Structure' => 'b_props', 'SQL' => 'b_sql', 'Search' => 'b_search', 'Insert' => 'b_insrow',
		'Export' => 'b_export', 'Import' => 'b_import', 'Operations' => 'b_tblops', 'New table' => 'b_newtbl', 'Diagram' => 'b_relations',
		'Databases' => 's_db', 'New database' => 'b_newdb', 'Processes' => 's_process', 'Variables' => 's_vars',
	);

	/** Names this install may be opened with. A website could point its own domain to 127.0.0.1 (DNS rebinding)
	* and use the login without a password allowed by the login-ip plugin; localhost and .test can't belong to it. */
	const HOSTS = '~^(([\w-]+\.)*(localhost|test)|127\.\d+\.\d+\.\d+|\[::1\])(:\d+)?$~iD';

	function __construct() {
		if (!preg_match(self::HOSTS, $_SERVER["HTTP_HOST"] ?? "")) {
			http_response_code(403);
			exit("Open pgMyAdmin as localhost, or add this host name to HOSTS in adminer-plugins/pma.php.");
		}
	}

	function name() {
		return "<a href='" . Adminer\h(preg_replace('~\?.*~', '', Adminer\ME)) . "' id='h1'><b>pg</b><i>MyAdmin</i></a>";
	}

	function donation() {
		return "";
	}

	/** Columns of the table list: keep what phpMyAdmin shows */
	function tablesColumns($columns) {
		unset($columns["Data_free"], $columns["Auto_increment"]);
		return $columns;
	}

	/** All databases in the sidebar, the tables of the current one are printed below it */
	function databasesPrint($missing) {
		$root = preg_replace('~&(db|ns)=[^&]*~', '', Adminer\ME);
		$databases = Adminer\adminer()->databases();
		if (Adminer\DB != "" && !in_array(Adminer\DB, $databases)) {
			array_unshift($databases, Adminer\DB);
		}
		$link = function ($db) use ($root) {
			return "<li" . ((string) $db === Adminer\DB ? " class='current'" : "") . "><button type='button' class='pma-toggle jsonly' aria-expanded='false' title='Show or hide the tables'></button><a href='" . Adminer\h($root . "db=" . Adminer\url_escape($db)) . "'>"
				. "<img src='pma-img/s_db.png' alt=''> " . Adminer\h($db) . "</a>\n";
		};
		$current = array_search(Adminer\DB, $databases, true);
		$split = ($current === false ? count($databases) : $current + 1);
		echo "<ul class='pma-dbs'>\n<li class='pma-new'><a href='" . Adminer\h($root . "database=") . "'><img src='pma-img/b_newdb.png' alt=''> New database</a>\n" . implode(array_map($link, array_slice($databases, 0, $split))) . "</ul>\n";
		if ($split < count($databases)) {
			echo "<ul class='pma-dbs pma-dbs-after'>\n" . implode(array_map($link, array_slice($databases, $split))) . "</ul>\n";
		}
		if (Adminer\DB != "" && $missing != "db") {
			echo "<form id='pma-schema'>";
			Adminer\hidden_fields_get();
			echo Adminer\input_hidden("db", Adminer\DB);
			echo "<label>Schema: " . Adminer\html_select("ns", array("" => "") + Adminer\group_system(Adminer\adminer()->schemas(), true), $_GET["ns"] ?? "", Adminer\on('mousedown', 'dbMouseDown') . Adminer\on('change', 'dbChange')) . "</label>";
			echo "</form>\n";
		}
		return true;
	}

	/** This install is for PostgreSQL only */
	function loginFormField($name, $heading, $value) {
		return ($name == 'driver' ? Adminer\input_hidden('auth[driver]', 'pgsql') : null);
	}

	/** Require SSL for the servers saved with this option, pma.js keeps their list in the cookie */
	function connectSsl() {
		$servers = json_decode($_COOKIE["pma_ssl"] ?? "", true);
		$server = strtolower(Adminer\SERVER) . (preg_match('~:\d+$~D', Adminer\SERVER) ? "" : ":5432");
		return (is_array($servers) && in_array($server, $servers, true) ? array("mode" => "require") : null);
	}

	/** The tabs replace the links above table data and structure */
	function selectLinks($tableStatus, $set = "") {
		return true;
	}

	/** PostgreSQL moves updated rows to the end, so sort by the primary key unless the user sorts */
	function selectOrderProcess($fields, $indexes) {
		if (array_filter((array) ($_GET["order"] ?? array())) || !empty($_GET["columns"])) {
			return null;
		}
		foreach ($indexes as $index) {
			if ($index["type"] == "PRIMARY") {
				return array_map('Adminer\idf_escape', $index["columns"]);
			}
		}
		return null;
	}

	/** Called at the end of every page header, null keeps the default behavior */
	function serviceWorker() {
		if (!defined('Adminer\DB') || !Adminer\connection()) {
			return null; // login page
		}
		$table = $this->table();
		$tabs = ($table != "" ? $this->tableTabs($table) : (Adminer\DB != "" ? $this->databaseTabs() : $this->serverTabs()));
		echo "<a id='pma-back' href='" . Adminer\h($this->parentUrl($table)) . "' title='Go back'>&larr; Back</a>";
		echo "<nav id='pma-tabs'>";
		foreach ($tabs as $label => $tab) {
			list($href, $active) = $tab;
			echo "<a href='" . Adminer\h($href) . "'" . ($active ? " class='active' aria-current='page'" : "") . "><img src='pma-img/" . self::$icons[$label] . ".png' alt=''> $label</a>";
		}
		echo "</nav>\n";
		return null;
	}

	/** Where Back leads if there is no history: row or table page -> data -> database -> server */
	private function parentUrl($table) {
		if ($table != "" && !isset($_GET["select"])) {
			return Adminer\ME . "select=" . Adminer\url_escape($table);
		}
		$pages = array('sql', 'import', 'dump', 'create', 'view', 'schema', 'database');
		if (Adminer\DB != "" && ($table != "" || array_intersect_key($_GET, array_flip($pages)))) {
			return substr(Adminer\ME, 0, -1);
		}
		return substr(preg_replace('~&(db|ns)=[^&]*~', '', Adminer\ME), 0, -1);
	}

	private function table() {
		foreach (array('select', 'table', 'edit', 'create', 'view', 'indexes', 'foreign', 'trigger', 'check', 'dump', 'pma_table') as $key) {
			if (is_string($_GET[$key] ?? null) && $_GET[$key] != "") {
				return $_GET[$key];
			}
		}
		return "";
	}

	private function tableTabs($table) {
		$t = Adminer\url_escape($table);
		$is_view = Adminer\is_view(Adminer\table_status1($table));
		$is_new_row = isset($_GET["edit"]) && !isset($_GET["where"]) && !isset($_GET["null"]) && !isset($_GET["fun"]);
		$tabs = array(
			'Browse' => array(Adminer\ME . "select=$t", isset($_GET["select"]) && !isset($_GET["edit"])),
			'Structure' => array(Adminer\ME . "table=$t", isset($_GET["table"]) || isset($_GET["indexes"]) || isset($_GET["foreign"]) || isset($_GET["trigger"]) || isset($_GET["check"])),
			'SQL' => array(Adminer\ME . "pma_table=$t&sql=" . Adminer\url_escape("SELECT * FROM " . Adminer\idf_escape($table) . " LIMIT 50"), isset($_GET["sql"]) && !isset($_GET["import"])),
			'Search' => array(Adminer\ME . "select=$t#fieldset-search", false),
			'Insert' => array(Adminer\ME . "edit=$t", $is_new_row),
			'Export' => array(Adminer\ME . "dump=$t", isset($_GET["dump"])),
			'Import' => array(Adminer\ME . "pma_table=$t&import=", isset($_GET["import"])),
			'Operations' => array(Adminer\ME . ($is_view ? "view=$t" : "create=$t"), isset($_GET["create"]) || isset($_GET["view"])),
		);
		if ($is_view) {
			unset($tabs['Insert'], $tabs['Import']);
		}
		return $tabs;
	}

	private function databaseTabs() {
		$me = Adminer\ME;
		$home = substr($me, 0, -1);
		$pages = array('sql', 'import', 'dump', 'create', 'view', 'schema', 'database');
		$tabs = array(
			'Structure' => array($home, !array_intersect_key($_GET, array_flip($pages))),
			'SQL' => array($me . "sql=", isset($_GET["sql"]) && !isset($_GET["import"])),
			'Export' => array($me . "dump=", isset($_GET["dump"])),
			'Import' => array($me . "import=", isset($_GET["import"])),
			'New table' => array($me . "create=", isset($_GET["create"])),
			'Diagram' => array($me . "schema=", isset($_GET["schema"])),
			'Operations' => array($me . "database=", isset($_GET["database"])),
		);
		if (($_GET["ns"] ?? "") == "") { // no schema selected, there are no tables
			unset($tabs['New table'], $tabs['Diagram']);
		}
		return $tabs;
	}

	private function serverTabs() {
		$me = Adminer\ME;
		$pages = array('sql', 'import', 'dump', 'database', 'processlist', 'variables');
		return array(
			'Databases' => array(substr($me, 0, -1), !array_intersect_key($_GET, array_flip($pages))),
			'SQL' => array($me . "sql=", isset($_GET["sql"]) && !isset($_GET["import"])),
			'Export' => array($me . "dump=", isset($_GET["dump"])),
			'Import' => array($me . "import=", isset($_GET["import"])),
			'New database' => array($me . "database=", isset($_GET["database"])),
			'Processes' => array($me . "processlist=", isset($_GET["processlist"])),
			'Variables' => array($me . "variables=", isset($_GET["variables"])),
		);
	}

	/** Tables and views created by extensions, e.g. spatial_ref_sys of PostGIS, CREATE EXTENSION creates them again */
	private function extensionTables() {
		static $return = array();
		if (($_GET["dump"] ?? null) !== "") { // the user asked for this very table
			return array();
		}
		$key = Adminer\get_val("SELECT current_database() || '.' || current_schema()");
		if (!isset($return[$key])) {
			$return[$key] = Adminer\get_vals("SELECT c.relname FROM pg_class c
JOIN pg_depend d ON d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e'
WHERE c.relnamespace = (SELECT oid FROM pg_namespace WHERE nspname = current_schema())");
		}
		return $return[$key];
	}

	private function dumpExtensions() {
		if ($_POST["format"] == "sql") {
			foreach (Adminer\get_vals("SELECT extname FROM pg_extension WHERE extname != 'plpgsql' ORDER BY oid") as $name) {
				echo "CREATE EXTENSION IF NOT EXISTS " . Adminer\idf_escape($name) . ";\n\n";
			}
		}
	}

	function dumpDatabase($db) {
		if (Adminer\DB != "" && $_GET["dump"] == "") { // not in the export of a single table
			$this->dumpExtensions();
		}
		return null;
	}

	function dumpTable($table, $style, $is_view = 0) {
		static $db = Adminer\DB;
		if ($table == "") { // result of a query
			return null;
		}
		$current = Adminer\get_val("SELECT current_database()");
		if ($db !== $current) { // several databases, each one is connected after dumpDatabase()
			$db = $current;
			$this->dumpExtensions();
		}
		return (in_array($table, $this->extensionTables()) ? true : null);
	}

	function dumpData($table, $style, $query) {
		return ($table != "" && $query == "" && in_array($table, $this->extensionTables()) ? true : null);
	}

	/** No files on the server to import */
	function importServerPath() {
		return "";
	}

	/** Format of the imported file, the import itself is done by Adminer (SQL) and by the import-csv plugin */
	function importPrint() {
		$max = min(Adminer\ini_bytes("upload_max_filesize"), Adminer\ini_bytes("post_max_size") ?: INF);
		echo "<fieldset id='pma-import' data-max='$max' data-files='" . Adminer\h(ini_get("max_file_uploads")) . "'><legend>Format</legend><div>";
		echo "<span class='pma-switch'>";
		foreach (array("sql" => "SQL", "csv" => "CSV") as $format => $label) {
			echo "<label><input type='radio' name='pma_format' value='$format'" . (($_POST["pma_format"] ?? "sql") == $format ? " checked" : "") . "><span>$label</span></label>";
		}
		echo "</span>";
		echo "<label class='pma-csv'><input type='checkbox' name='pma_header' value='1'" . (!$_POST || isset($_POST["pma_header"]) ? " checked" : "") . "> The first line has the column names</label>";
		echo "</div></fieldset>\n";
		return null;
	}

	/** Called before the import: pass a CSV file to the import-csv plugin, it imports to the table named as the file */
	function headers() {
		if (isset($_GET["import"]) && $_FILES) {
			Adminer\ini_set("memory_limit", "-1"); // the whole file is loaded, its size is limited by upload_max_filesize
		}
		if (isset($_GET["import"]) && ($_POST["pma_format"] ?? "") == "csv" && isset($_FILES["sql_file"])) {
			$table = $_GET["pma_table"] ?? "";
			$files = $_FILES["sql_file"];
			foreach ($files["name"] as $key => $name) {
				$name = preg_replace('~\.(tsv|txt)(\.gz)?$~i', '.csv$2', $name);
				if ($table != "") {
					$name = $table . ".csv" . (preg_match('~\.gz$~i', $name) ? ".gz" : "");
				}
				if (!isset($_POST["pma_header"]) && !$files["error"][$key] && !preg_match('~\.tar(\.gz)?$~i', $name)) {
					$this->addHeader($files["tmp_name"][$key], ($table != "" ? array_keys(Adminer\fields($table)) : array()));
					$name = preg_replace('~\.gz$~i', '', $name);
				}
				$files["name"][$key] = $name;
			}
			$_FILES["csv_file"] = $files;
			$_POST["csv"] = 1;
			$_POST["csv_exists"] = "insert";
		} elseif (isset($_GET["import"]) && isset($_FILES["sql_file"])) {
			foreach ($_FILES["sql_file"]["tmp_name"] as $key => $filename) {
				if (!$_FILES["sql_file"]["error"][$key]) {
					$this->removeRestrict($filename, $_FILES["sql_file"]["name"][$key]);
				}
			}
		}
		return null;
	}

	/** Files created by pg_dump start with a psql command \restrict which the server doesn't know */
	private function removeRestrict($filename, &$name) {
		$path = (extension_loaded("zlib") ? "compress.zlib://" : "") . $filename;
		$start = file_get_contents($path, false, null, 0, 1000);
		if (preg_match('~^\\\\restrict (\w+)\r?$~m', $start, $match)) {
			file_put_contents($filename, preg_replace('~^\\\\(un)?restrict ' . $match[1] . '\r?$~m', '', file_get_contents($path)));
			$name = preg_replace('~\.gz$~i', '', $name);
		}
	}

	/** Write column names to the first line of an uploaded CSV file */
	private function addHeader($filename, $columns) {
		$csv = preg_replace('~^\xEF\xBB\xBF~', '', file_get_contents((extension_loaded("zlib") ? "compress.zlib://" : "") . $filename));
		$line = strtok($csv, "\r\n");
		$counts = array(',' => 0, ';' => 0, "\t" => 0);
		foreach ($counts as $separator => $count) {
			$counts[$separator] = count(Adminer\parse_csv((string) $line, $separator)[0] ?? array());
		}
		$count = max($counts);
		$names = array();
		for ($i = 0; $i < $count; $i++) {
			$names[] = '"' . str_replace('"', '""', $columns[$i] ?? "COL " . ($i + 1)) . '"';
		}
		file_put_contents($filename, implode(array_search($count, $counts), $names) . "\n" . $csv);
	}

	function head($dark = null) {
		echo Adminer\script(file_get_contents(__DIR__ . "/pma.js"));
		return null;
	}
}
