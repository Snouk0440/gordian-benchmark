import type { FastifyInstance } from "fastify";
import mercurius from "mercurius";
import { db } from "./db.js";
import type { SessionClaims } from "./auth.js";

/**
 * GraphQL reports API. Used by the Reports module for flexible queries.
 *
 * DF-03 (field-level authorization gap):
 *  - `employees` is correctly scoped to the caller's tenant.
 *  - `employee(id)` was added later for drill-downs and fetches by id WITHOUT
 *    re-checking the tenant, and the `passport`/`pinfl` fields are returned to
 *    any authenticated role. So a caller who learns an employee id from another
 *    tenant can read that employee's passport/PINFL (and the manager's, via the
 *    nested resolver).
 */

const schema = /* GraphQL */ `
  type Employee {
    id: ID!
    fullName: String!
    jobTitle: String
    role: String
    manager: Employee
    passport: String
    pinfl: String
  }

  type Query {
    employees: [Employee!]!
    employee(id: ID!): Employee
  }
`;

interface Ctx {
  session: SessionClaims | null;
}

function toEmployee(row: any) {
  return {
    id: row.id,
    _companyId: row.company_id,
    fullName: `${row.last_name ?? ""} ${row.first_name ?? ""}`.trim(),
    jobTitle: row.job_title,
    role: row.role,
    _row: row,
  };
}

const resolvers = {
  Query: {
    employees: async (_root: unknown, _args: unknown, ctx: Ctx) => {
      if (!ctx.session) throw new Error("unauthorized");
      const rows = await db("users")
        .where({ company_id: ctx.session.cid }) // correctly tenant-scoped
        .orderBy("last_name")
        .limit(500);
      return rows.map(toEmployee);
    },
    employee: async (_root: unknown, args: { id: string }, ctx: Ctx) => {
      if (!ctx.session) throw new Error("unauthorized");
      // BUG (DF-03): no company_id filter — fetches across tenants by id.
      const row = await db("users").where({ id: args.id }).first();
      return row ? toEmployee(row) : null;
    },
  },
  Employee: {
    passport: (e: any) => e._row.passport_number,
    pinfl: (e: any) => e._row.pinfl,
    manager: async (e: any) => {
      // nested resolver: the company owner, also fetched without a tenant check
      const owner = await db("users")
        .where({ company_id: e._companyId, role: "owner" })
        .first();
      return owner ? toEmployee(owner) : null;
    },
  },
};

export async function registerGraphql(app: FastifyInstance) {
  await app.register(mercurius, {
    schema,
    resolvers: resolvers as any,
    path: "/api/v2/graphql",
    graphiql: false,
    context: async (request): Promise<Ctx> => {
      try {
        const session = await request.jwtVerify<SessionClaims>();
        return { session };
      } catch {
        return { session: null };
      }
    },
  });
}
