import type { AttributeKind, Cardinality, ERDiagram } from '@/features/er-builder/types';
import { layoutDiagram } from './er-layout';

/*
 * Sample diagrams. Positions are worked out by the layout engine when a preset
 * loads, so only the structure lives here.
 */

type EntitySpec = [id: string, name: string, weak?: boolean];
type AttributeSpec = [entityId: string, name: string, kind?: AttributeKind];
type RelationshipSpec = [name: string, cardinality: Cardinality, from: string, to: string];

function build(entities: EntitySpec[], attributes: AttributeSpec[], relationships: RelationshipSpec[]): ERDiagram {
  const origin = { x: 0, y: 0 };
  return layoutDiagram({
    entities: entities.map(([id, name, weak]) => ({ id, name, isWeak: Boolean(weak), position: origin })),
    attributes: attributes.map(([entityId, name, kind], i) => ({
      id: `a${i + 1}`,
      name,
      kind: kind ?? 'regular',
      entityId,
      position: origin,
    })),
    relationships: relationships.map(([name, cardinality, from, to], i) => ({
      id: `r${i + 1}`,
      name,
      cardinality,
      entities: [from, to],
      position: origin,
    })),
  });
}

export interface ERPreset {
  id: string;
  label: string;
  description: string;
  build: () => ERDiagram;
}

export const ER_PRESETS: ERPreset[] = [
  {
    id: 'university',
    label: 'University',
    description: 'Students, departments and courses',
    build: () =>
      build(
        [
          ['e1', 'Student'],
          ['e2', 'Department'],
          ['e3', 'Course'],
        ],
        [
          ['e1', 'student_id', 'key'],
          ['e1', 'name'],
          ['e1', 'gpa'],
          ['e2', 'dept_id', 'key'],
          ['e2', 'dept_name'],
          ['e3', 'course_id', 'key'],
          ['e3', 'title'],
          ['e3', 'credits'],
        ],
        [
          ['belongs_to', '1:N', 'e2', 'e1'],
          ['enrolls', 'M:N', 'e1', 'e3'],
          ['offers', '1:N', 'e2', 'e3'],
        ],
      ),
  },
  {
    id: 'banking',
    label: 'Banking',
    description: 'Customers, accounts and branches',
    build: () =>
      build(
        [
          ['e1', 'Customer'],
          ['e2', 'Account'],
          ['e3', 'Branch'],
        ],
        [
          ['e1', 'cust_id', 'key'],
          ['e1', 'name'],
          ['e1', 'phone', 'multivalued'],
          ['e2', 'acct_no', 'key'],
          ['e2', 'balance'],
          ['e3', 'branch_id', 'key'],
          ['e3', 'branch_name'],
          ['e3', 'city'],
        ],
        [
          ['has', '1:N', 'e1', 'e2'],
          ['maintained_at', '1:N', 'e3', 'e2'],
        ],
      ),
  },
  {
    id: 'credentia',
    label: 'Credentia',
    description: 'Users, profiles, classes and enrolments',
    build: () =>
      build(
        [
          ['e1', 'User'],
          ['e2', 'StudentInfo'],
          ['e3', 'FacultyInfo'],
          ['e4', 'Class'],
          ['e5', 'ClassEnrollment', true],
        ],
        [
          ['e1', 'id', 'key'],
          ['e1', 'email'],
          ['e1', 'role'],
          ['e2', 'id', 'key'],
          ['e2', 'userId'],
          ['e2', 'registrationNumber'],
          ['e3', 'id', 'key'],
          ['e3', 'userId'],
          ['e3', 'employeeId'],
          ['e4', 'id', 'key'],
          ['e4', 'uniqueCode'],
          ['e4', 'facultyId'],
          ['e5', 'id', 'key'],
          ['e5', 'classId'],
          ['e5', 'studentId'],
        ],
        [
          ['has_student_profile', '1:1', 'e1', 'e2'],
          ['has_faculty_profile', '1:1', 'e1', 'e3'],
          ['teaches', '1:N', 'e3', 'e4'],
          ['enrolls_in', '1:N', 'e4', 'e5'],
          ['student_enrollment', '1:N', 'e2', 'e5'],
        ],
      ),
  },
];
