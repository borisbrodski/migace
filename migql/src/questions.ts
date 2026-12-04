/**
 * The questions of the part API: what a part may ask about the schema of the database as it is now.
 * The descriptions are those of the table in `MIG-Ace-vault/migql/functions.md`; a test keeps both the same.
 */
export interface Question {
    /** The type of the node in the syntax tree. */
    type: string;
    /** The form, as completion and hover show it. */
    form: string;
    /** What completion inserts, with places to fill in. */
    template: string;
    /** The example of the note Functions. */
    example: string;
    /** When the question is true. */
    description: string;
}

export const QUESTIONS: Question[] = [
    {
        type: 'TableExists', form: 'table … exists', template: 'table ${1:table} exists',
        example: 'table review exists', description: 'the table exists',
    },
    {
        type: 'ColumnExists', form: 'column … exists', template: 'column ${1:table}.${2:column} exists',
        example: 'column book.isbn exists', description: 'the column exists',
    },
    {
        type: 'IndexExists', form: 'index … exists', template: 'index ${1:index} exists',
        example: 'index book_title_idx exists', description: 'the index exists',
    },
    {
        type: 'ConstraintExists', form: 'constraint … exists', template: 'constraint ${1:table}.${2:constraint} exists',
        example: 'constraint book.book_price_positive exists', description: 'the table has a constraint of that name',
    },
    {
        type: 'SequenceExists', form: 'sequence … exists', template: 'sequence ${1:sequence} exists',
        example: 'sequence book_seq exists', description: 'the sequence exists',
    },
    {
        type: 'ColumnNullable', form: 'column … is nullable', template: 'column ${1:table}.${2:column} is nullable',
        example: 'column book.isbn is nullable', description: 'the column may be empty; `is not nullable` for the opposite',
    },
    {
        type: 'ColumnHasType', form: 'column … has type …', template: 'column ${1:table}.${2:column} has type ${3:type}',
        example: 'column book.price has type numeric(10,2)',
        description: 'the column has that type; two names of one type, such as `int` and `integer`, are the same',
    },
    {
        type: 'TableHasRows', form: 'table … has rows', template: 'table ${1:table} has rows',
        example: 'table review has rows', description: 'the table has at least one row',
    },
];

/** The first word of a question: completion offers the questions where this keyword may start a condition. */
export const QUESTION_WORDS = new Set(QUESTIONS.map(question => question.form.split(' ')[0]));
