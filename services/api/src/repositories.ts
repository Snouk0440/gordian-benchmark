import { db } from "./db.js";
import type { Role } from "./auth.js";

/**
 * Repository layer. Business logic depends on these methods, not on raw SQL.
 * Everything here is parameterized/safe. When planted injection bugs arrive in
 * later parts, they live in ONE clearly-scoped spot (a hand-built ORDER BY, a
 * worker-side concat) instead of being smeared across the codebase.
 */

export interface UserRow {
  id: string;
  company_id: string;
  role: Role;
  email: string;
  first_name: string;
  last_name: string;
  patronymic: string;
  password_hash: string;
}

// Fields safe to return to a normal API consumer (NO passport/pinfl/backup_code).
export const PUBLIC_USER_FIELDS = [
  "id",
  "company_id",
  "role",
  "email",
  "first_name",
  "last_name",
  "patronymic",
  "job_title",
  "avatar",
] as const;

export const users = {
  async findByEmail(email: string) {
    return db("users").where({ email: email.toLowerCase() }).first();
  },
  async findById(id: string) {
    return db("users").where({ id }).first();
  },
  async findPublicById(id: string, companyId: string) {
    return db("users")
      .where({ id, company_id: companyId })
      .first(...PUBLIC_USER_FIELDS);
  },
  async create(row: Partial<UserRow> & Record<string, unknown>) {
    const [created] = await db("users").insert(row).returning("*");
    return created;
  },
  async listByCompany(companyId: string) {
    return db("users")
      .where({ company_id: companyId })
      .select(...PUBLIC_USER_FIELDS)
      .orderBy("last_name");
  },
};

export const companies = {
  async findById(id: string) {
    return db("companies").where({ id }).first();
  },
  async findBySlug(slug: string) {
    return db("companies").where({ slug }).first();
  },
  async create(row: Record<string, unknown>) {
    const [created] = await db("companies").insert(row).returning("*");
    return created;
  },
};

export const memberships = {
  async forUser(userId: string) {
    return db("memberships")
      .join("companies", "companies.id", "memberships.company_id")
      .where("memberships.user_id", userId)
      .andWhere("memberships.status", "active")
      .select(
        "memberships.company_id",
        "memberships.role",
        "companies.name",
        "companies.slug",
      );
  },
  async find(userId: string, companyId: string) {
    return db("memberships")
      .where({ user_id: userId, company_id: companyId, status: "active" })
      .first();
  },
  async create(row: Record<string, unknown>) {
    const [created] = await db("memberships").insert(row).returning("*");
    return created;
  },
};
