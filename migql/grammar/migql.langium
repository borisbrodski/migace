grammar Migql

// ---------------------------------------------------------------------------------------------
// The envelope: the keys of a snippet file.
//
// Every key is an entry of its own. A key that appears twice or is missing is found by the
// validator, which can say more than a parser error can.
// ---------------------------------------------------------------------------------------------

entry Snippet:
    entries+=SnippetEntry*;

SnippetEntry:
    NameEntry | UidEntry | DocEntry | WhenEntry | LetEntry | PartsEntry | TestdataEntry
    | ChangedEntry | RetiredEntry | RequiresDowntimeEntry | FormerNamesEntry;

NameEntry:
    kind=(
        /** The name of the snippet: `YYYYMMDD-HHMM-slug`. Snippets run in the order of their names. */
        'migration:'
        | /** The name of a repair snippet. It corrects what an earlier snippet did, where a condition says so. */
          'repair:'
    ) name=WORD EOL;

UidEntry:
    /** The identity of the snippet. It is created once and never changes; the database remembers the snippet by it. */
    'uid:' value=WORD EOL;

DocEntry:
    /**
     * What the snippet or the part is for, written for the administrator who runs the script. The script shows it
     * as a comment, and the log of a failed part repeats it. One line, or several in a block: `doc: |`.
     */
    'doc:' text=TEXT EOL;

ChangedEntry:
    /**
     * The reason for an intended change to a released snippet. Without it the guard of released snippets reports
     * the change. The key may stand alone for a moment, as the quick fix writes it; the guard then asks for the reason.
     */
    'changed:' reason=TEXT? EOL;

RetiredEntry:
    /** The snippet or the part never runs again. Databases that ran it keep their record, and `ran` stays true there. */
    'retired:' reason=TEXT EOL;

FormerNamesEntry:
    /**
     * The names that the part had before, or the slugs of the snippet without date and time. The ledger and
     * the conditions `ran` still find it by them. One name, or a list: `[link-staus, link]`.
     */
    'former-names:' (names+=WORD | '[' names+=WORD (',' names+=WORD)* ']') EOL;

RequiresDowntimeEntry:
    /** The snippet may only run while the application is stopped. */
    'requires-downtime:' (value?='true' | 'false') EOL;

WhenEntry:
    /** Runs the part only if the condition is true. Otherwise it is skipped and looked at again on the next run. It is no key of a snippet. */
    'when:' condition=Expression EOL;

LetEntry:
    /** Names for conditions that are used more than once. */
    'let:' INDENT definitions+=LetDefinition+ DEDENT;

LetDefinition:
    name=NAME ':' condition=Expression EOL;

PartsEntry:
    /** The steps of the snippet, in the order in which they run. Every part has a name and one operation. */
    'parts:' INDENT parts+=Part+ DEDENT;

Part:
    DASH name=NAME ':' (INDENT entries+=PartEntry+ DEDENT)?;

PartEntry:
    DoEntry | ActionEntry | NewColumnEntry | InsertEntry | UpsertEntry | NativeEntry | StopEntry
    | WhenEntry | VerifyEntry | BatchEntry | ExpectRowsEntry | PhaseEntry | TodoEntry | RetiredEntry | FormerNamesEntry | DocEntry;

DoEntry:
    /** One statement in the statement language. It is checked and then translated for the database. */
    'do:' statement=Statement EOL;

/**
 * An action: an operation for which MIG-Ace chooses the statements. Its parameters are YAML keys,
 * on one line in `{ … }` or one per line. The catalogue of actions is in src/actions/catalogue.ts,
 * the descriptions are in constructs/<action>/construct.md.
 */
ActionEntry:
    action=('column-ensure:' | 'column-rename:' | 'column-set-not-null:' | 'constraint-add-check:' | 'constraint-add-foreign-key:')
    (map=FlowMap EOL | INDENT values+=ColumnValue+ DEDENT);

NewColumnEntry:
    /** What the new column of a `column-rename` has, as a list of statements: first its `alter table … add column`, then each index and
     * constraint with the new name of the column in it. An index that MigQL cannot write stands in the SQL of the database: `- postgresql: create index …`. */
    'new-column:' INDENT items+=NewColumnItem+ DEDENT;

NewColumnItem:
    DASH (statement=Statement | dialect=NAME ':' sql=TEXT) EOL;

InsertEntry:
    /** Inserts rows, written as YAML: `into`, and `values` for one row or `rows` for several. */
    'insert:' INDENT entries+=InsertSpecEntry+ DEDENT;

UpsertEntry:
    /** Inserts the rows that are missing and updates the rows that exist, found by `key`. Written with `into`, `key` and `rows`. */
    'upsert:' INDENT entries+=UpsertSpecEntry+ DEDENT;

UpsertSpecEntry:
    IntoEntry | KeyEntry | RowsEntry;

KeyEntry:
    /** The column by which an existing row is found, or a list of columns: `[book_id, currency]`. */
    'key:' (columns+=Name | '[' columns+=Name (',' columns+=Name)* ']') EOL;

InsertSpecEntry:
    IntoEntry | ValuesEntry | RowsEntry;

ValuesEntry:
    'values:' INDENT values+=ColumnValue+ DEDENT;

RowsEntry:
    'rows:' INDENT rows+=InsertRow+ DEDENT;

InsertRow:
    DASH map=FlowMap EOL;

/** A column and its value on a line of its own. */
ColumnValue:
    column=NAME ':' value=Expression EOL;

/** Columns and values on one line: `{ id: 1, code: 'OPEN' }`. */
FlowMap:
    {infer FlowMap} '{' (values+=FlowValue (',' values+=FlowValue)*)? '}';

FlowValue infers ColumnValue:
    column=NAME ':' value=Expression;

IntoEntry:
    'into:' table=Name EOL;

NativeEntry:
    /** SQL in the dialect of one database, one entry per database. It is sent as it is. */
    'native:' INDENT variants+=NativeVariant+ DEDENT;

NativeVariant:
    dialect=NAME ':' sql=TEXT EOL;

StopEntry:
    /** Ends the run with a message for a person, for a case that cannot be repaired automatically. */
    'stop:' message=TEXT EOL;

VerifyEntry:
    kind=(
        /** Fails the part before it runs if the condition is not true. Nothing is changed then. */
        'verify-before:'
        | /** Fails the part after it ran if the condition is not true. Its change is undone. */
          'verify-after:'
    ) (condition=Expression EOL | INDENT checks+=QuantifierCheck+ DEDENT);

QuantifierCheck:
    DASH quantifier=('all:' | 'none:' | 'exists:' | 'single:') condition=Expression EOL;

BatchEntry:
    /** Runs a data statement in portions and saves after each: `20000 by id`. An interrupted run continues with the next portion. */
    'batch:' size=INT 'by' column=Name EOL;

ExpectRowsEntry:
    /** How many rows the statement may change, as named bounds: `{ at-least: 0, at-most: 50 }`. The bounds are
     * `exactly`, `at-least`, `at-most`, `more-than` and `less-than`. Outside them the part fails and nothing is changed. */
    'expect-rows:' (map=FlowMap EOL | INDENT values+=ColumnValue+ DEDENT | min=INT ('..' max=INT)? EOL);

PhaseEntry:
    /** `finish` marks a part that breaks older application versions. It runs only when no older version is left.
     * `start`, the default, is a part that is safe while older versions still run. */
    'phase:' phase=('start' | 'finish') EOL;

TodoEntry:
    /** An open decision. The migration script cannot be built while a todo is left. */
    'todo:' text=TEXT EOL;

TestdataEntry:
    kind=(
        /** Rows that the proof inserts after the snippet ran, so that later snippets work on filled tables. */
        'testdata:'
        | /** Rows that the proof inserts before the snippet runs, in the old shape of the tables. */
          'testdata-before:'
    ) INDENT rows+=TestRow+ DEDENT;

TestRow:
    DASH entries+=TestRowEntry+;

TestRowEntry:
    TableEntry | AsEntry | FillEntry | RowEntry;

AsEntry:
    'as:' name=Name EOL;

FillEntry:
    'fill:' mode=('all' | 'required') EOL;

RowEntry:
    'row:' (map=FlowMap EOL | INDENT values+=ColumnValue+ DEDENT);

TableEntry:
    'table:' table=Name EOL;

// ---------------------------------------------------------------------------------------------
// The statement language.
// ---------------------------------------------------------------------------------------------

Statement:
    CreateTable | AlterTable | CreateIndex | DropTable | DropIndex
    | Update | Delete | Insert
    | RemovedStatement;

// Two statements of the first implementation that are actions now. They are still read,
// so that the error can show the author the action with the same content.
RemovedStatement:
    {infer RemovedEnsureColumn} 'ensure' 'column' table=Name '.' column=ColumnDefinition
    | {infer RemovedRenameColumn} 'rename' 'column' table=Name '.' column=Name 'to' newName=Name;

CreateTable:
    'create' 'table' name=Name '(' elements+=TableElement (',' elements+=TableElement)* ')';

TableElement:
    TableConstraint | ColumnDefinition;

ColumnDefinition:
    name=Name type=DataType constraints+=ColumnConstraint*;

ColumnConstraint:
    {infer NotNull} 'not' 'null'
    | {infer DefaultValue} 'default' value=Additive
    | {infer ColumnCheck} 'check' '(' condition=Expression ')'
    | {infer ColumnReferences} 'references' table=Name ('(' column=Name ')')? ('on' 'delete' onDelete=DeleteRule)?
    | {infer ColumnPrimaryKey} 'primary' 'key'
    | {infer ColumnUnique} 'unique';

TableConstraint:
    ('constraint' name=Name)? rule=ConstraintRule;

ConstraintRule:
    {infer PrimaryKey} 'primary' 'key' '(' columns+=Name (',' columns+=Name)* ')'
    | {infer Unique} 'unique' '(' columns+=Name (',' columns+=Name)* ')'
    | {infer Check} 'check' '(' condition=Expression ')'
    | {infer ForeignKey} 'foreign' 'key' '(' columns+=Name (',' columns+=Name)* ')'
        'references' table=Name ('(' referenced+=Name (',' referenced+=Name)* ')')? ('on' 'delete' onDelete=DeleteRule)?;

AlterTable:
    'alter' 'table' table=Name action=AlterAction;

// The alternatives are written so that one token decides between them.
// The parser then reports an error at the wrong token and not at the start of the action.
AlterAction:
    'add' ({infer AddColumn} 'column' column=ColumnDefinition | {infer AddConstraint} constraint=TableConstraint)
    | 'drop' ({infer DropColumn} 'column' column=Name | {infer DropConstraint} 'constraint' name=Name)
    | 'alter' {infer AlterColumn} 'column' column=Name change=ColumnChange
    | 'rename' {infer RenameColumn} 'column' column=Name 'to' newName=Name;

ColumnChange:
    'set' ({infer SetNotNull} 'not' 'null' | {infer SetType} 'data' 'type' type=DataType ('using' using=Expression)? | {infer SetDefault} 'default' value=Additive)
    | 'drop' ({infer DropNotNull} 'not' 'null' | {infer DropDefault} 'default')
    | {infer SetType} 'type' type=DataType ('using' using=Expression)?;

CreateIndex:
    'create' unique?='unique'? 'index' concurrently?='concurrently'? name=Name
    'on' table=Name '(' columns+=Name (',' columns+=Name)* ')';

DropTable:
    'drop' 'table' name=Name;

DropIndex:
    'drop' 'index' concurrently?='concurrently'? name=Name;

Delete:
    'delete' 'from' table=Name alias=Name? ('where' condition=Expression)?;

Insert:
    'insert' 'into' table=Name '(' columns+=Name (',' columns+=Name)* ')'
    ('values' '(' values+=Expression (',' values+=Expression)* ')' | query=Select);

Update:
    'update' table=Name alias=Name? 'set' assignments+=Assignment (',' assignments+=Assignment)*
    ('where' condition=Expression)?;

Assignment:
    column=Name '=' value=Expression;

Select:
    'select' items+=Expression (',' items+=Expression)*
    'from' table=Name alias=Name?
    ('where' condition=Expression)?;

// ---------------------------------------------------------------------------------------------
// Expressions, from the weakest binding to the strongest.
// ---------------------------------------------------------------------------------------------

Expression:
    OrExpression;

OrExpression infers Expression:
    AndExpression ({infer BinaryExpression.left=current} operator='or' right=AndExpression)*;

AndExpression infers Expression:
    NotExpression ({infer BinaryExpression.left=current} operator='and' right=NotExpression)*;

NotExpression infers Expression:
    {infer NotExpression} 'not' operand=NotExpression
    | Predicate;

Predicate infers Expression:
    Additive (
        {infer BinaryExpression.left=current} operator=('=' | '<>' | '<=' | '>=' | '<' | '>') right=Additive
      | {infer IsNullExpression.operand=current} 'is' negated?='not'? 'null'
      | {infer InExpression.operand=current} negated?='not'? 'in'
            '(' (query=Select | values+=Expression (',' values+=Expression)*) ')'
      | {infer BetweenExpression.operand=current} negated?='not'? 'between' low=Additive 'and' high=Additive
      | {infer LikeExpression.operand=current} negated?='not'? 'like' pattern=Additive
    )?;

Additive infers Expression:
    Multiplicative ({infer BinaryExpression.left=current} operator=('+' | '-' | '||') right=Multiplicative)*;

Multiplicative infers Expression:
    Unary ({infer BinaryExpression.left=current} operator=('*' | '/') right=Unary)*;

Unary infers Expression:
    {infer NegativeExpression} '-' operand=Unary
    | Primary;

Primary infers Expression:
    {infer SubqueryExpression} '(' query=Select ')'
    | {infer ParenExpression} '(' expression=Expression ')'
    | {infer ExistsExpression} 'exists' '(' query=Select ')'
    | CaseExpression
    | {infer CastExpression} 'cast' '(' expression=Expression 'as' type=DataType ')'
    | {infer NextValueExpression} 'next' 'value' 'for' sequence=Name
    | {infer CurrentValue} value=('current_date' | 'current_timestamp')
    | Literal
    | {infer Placeholder} '?'
    | {infer NameList} '[' names+=Name (',' names+=Name)* ']'
    | DeleteRule
    | TypeValue
    | StateCondition
    | RanCondition
    | FunctionCall
    | {infer ColumnRef} table=Name '.' column=Name
    | NameRef;

/**
 * What happens to a row whose referenced row is deleted: after `on delete` of a foreign key, and as the value
 * of the parameter `on-delete`. `set` stands for `set null`, `no` for `no action`.
 */
DeleteRule:
    rule=('cascade' | 'restrict') | rule='set' 'null' | rule='no' 'action';

/**
 * A type of several words as the value of the parameter `type` of an action. A type of one word is a name there,
 * or a call with numbers: `varchar(200)`.
 */
TypeValue:
    (double?='double' 'precision' | character?='character' varying?='varying'?) ('(' parameters+=INT (',' parameters+=INT)* ')')?
        (zone=('with' | 'without') 'time' 'zone')?
    | name=Name ('(' parameters+=INT (',' parameters+=INT)* ')')? zone=('with' | 'without') 'time' 'zone';

/**
 * A question about the schema of the database as it is now, in the schema of the run: the part API.
 * A question about a table or a column that does not exist is false.
 */
StateCondition infers Expression:
    {infer ColumnExists} 'column' table=Name '.' column=Name 'exists'
    | {infer ColumnNullable} 'column' table=Name '.' column=Name 'is' negated?='not'? 'nullable'
    | {infer ColumnHasType} 'column' table=Name '.' column=Name 'has' 'type' type=DataType
    | {infer TableExists} 'table' table=Name 'exists'
    | {infer TableHasRows} 'table' table=Name 'has' 'rows'
    | {infer IndexExists} 'index' index=Name 'exists'
    | {infer ConstraintExists} 'constraint' table=Name '.' constraint=Name 'exists'
    | {infer SequenceExists} 'sequence' sequence=Name 'exists';

/** A question about the history of the database: did this part run, and in which version? */
RanCondition:
    'ran' part=[Part:PART_REF] ('from' release=RELEASE)?;

CaseExpression:
    'case' subject=Expression? branches+=CaseBranch+ ('else' otherwise=Expression)? 'end';

CaseBranch:
    'when' condition=Expression 'then' result=Expression;

FunctionCall:
    name=Name '(' (star?='*' | arguments+=Expression (',' arguments+=Expression)*)? ')';

/**
 * A name that stands alone. In a condition it is a name defined under `let`.
 * Inside a statement or a subquery it is a column of the table in use.
 */
NameRef:
    target=[LetDefinition:Name];

Literal infers Expression:
    {infer StringLiteral} value=STRING
    | {infer NumberLiteral} value=(DECIMAL | INT)
    | {infer DateLiteral} 'date' value=STRING
    | {infer NullLiteral} 'null'
    | {infer BooleanLiteral} (value?='true' | 'false');

/**
 * A type: one name, or a name of standard SQL with several words. A number in brackets stands where standard SQL
 * has it: `character varying(40)`, `timestamp(6) with time zone`.
 */
DataType:
    TypeWords;

fragment TypeWords:
    (double?='double' 'precision' | character?='character' varying?='varying'? | name=Name)
    ('(' parameters+=INT (',' parameters+=INT)* ')')?
    (zone=('with' | 'without') 'time' 'zone')?;

/**
 * A name of a table, a column or another object. It is exact: `email` and `Email` are two names,
 * and double quotes do not change a name.
 *
 * A keyword is accepted as a name without quotes if it never stands where the grammar has to
 * choose between it and a name. The list with the reasons is in the vault, migql/keywords.md.
 * Every other keyword, and a name with other characters, is written in double quotes.
 */
Name returns string:
    ID | QUOTED_ID
    | 'value' | 'key' | 'date' | 'type' | 'data' | 'next' | 'required' | 'finish' | 'start' | 'all' | 'by'
    | 'create' | 'alter' | 'drop' | 'add' | 'rename' | 'update' | 'delete' | 'insert'
    | 'table' | 'column' | 'index' | 'sequence' | 'nullable' | 'has' | 'rows'
    | 'on' | 'to' | 'for' | 'into' | 'values' | 'action'
    | 'precision' | 'varying' | 'with' | 'without' | 'time' | 'zone' | 'using';

// Tokens of the envelope. The MigQL lexer produces them; the patterns are never used.
terminal INDENT: 'synthetic:indent';
terminal DEDENT: 'synthetic:dedent';
terminal EOL: 'synthetic:eol';
terminal DASH: 'synthetic:dash';
terminal NAME: 'synthetic:name';
terminal WORD: 'synthetic:word';
terminal TEXT: 'synthetic:text';

// Tokens of the statement language.
// PART_REF is only read after `ran`, RELEASE only after `ran … from`. See MigqlTokenBuilder.
// Without the part, the reference names a whole snippet. The linker says that this is not allowed.
terminal PART_REF: /[A-Za-z0-9][\w-]*(\.[A-Za-z0-9][\w-]*)?/;
terminal RELEASE: /[A-Za-z0-9][\w.+-]*/;
hidden terminal WS: /[ \t\r\n]+/;
hidden terminal SQL_COMMENT: /--[^\n\r]*/;
terminal DECIMAL returns number: /[0-9]+\.[0-9]+/;
terminal INT returns number: /[0-9]+/;
terminal STRING: /'(?:[^']|'')*'/;
terminal ID: /[_a-zA-Z][\w_]*/;
terminal QUOTED_ID: /"(?:[^"\r\n]|"")*"/;
