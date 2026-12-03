export {
  isEscapedByBackslash,
  isMySqlLineCommentStart,
  stripSqlComments,
  transformSqlCodeSegments,
} from './lexer/sql-primitives';
export { replaceSqlIdentifiers } from './lexer/sql-tokenizer';
export {
  extractLeadingSqlVerb,
  extractPrivilegeTableTargets,
  extractReferencedTables,
  type SqlPrivilegeTableTarget,
} from './lexer/sql-privilege-analyzer';
export type { SqlTableReference } from './lexer/sql-table-refs';
