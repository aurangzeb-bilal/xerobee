import { asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { cancelInviteAction } from "@/app/team-actions";
import { InviteForm, MemberRow } from "@/components/TeamCards";
import { ROLES, ROLE_LABELS, ROLE_SUMMARIES, asRole, assignableRoles, can, canManageMember } from "@/lib/roles";
import { requireUser } from "@/lib/session";

const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });

export default async function TeamPage() {
  const { org, user } = await requireUser();
  const db = await getDb();
  const members = await db
    .select()
    .from(schema.users)
    .where(eq(schema.users.orgId, org.id))
    .orderBy(asc(schema.users.createdAt), asc(schema.users.id));
  const canManage = can(user.role, "team.manage");
  const invites = canManage
    ? await db.select().from(schema.invites).where(eq(schema.invites.orgId, org.id)).orderBy(asc(schema.invites.createdAt))
    : [];
  const roles = assignableRoles(user.role);
  const now = Date.now();

  return (
    <>
      <div className="pagehead">
        <h1>Team</h1>
        <div className="muted">
          The people who can sign in to {org.name}. You're signed in as {user.email} ({ROLE_LABELS[asRole(user.role)]}).
        </div>
      </div>

      {canManage && (
        <div className="card">
          <h2>Invite someone</h2>
          <InviteForm roles={roles} />
        </div>
      )}

      <div className="card">
        <h2>Members</h2>
        {members.map((member) => (
          <MemberRow
            key={member.id}
            roles={roles}
            member={{
              id: member.id,
              email: member.email,
              role: asRole(member.role),
              twoFactor: !!member.totpEnabledAt,
              joined: dateFormat.format(member.createdAt),
              you: member.id === user.id,
              manageable: member.id !== user.id && canManageMember(user.role, member.role),
            }}
          />
        ))}
      </div>

      {canManage && invites.length > 0 && (
        <div className="card">
          <h2>Invites waiting</h2>
          {invites.map((invite) => {
            const expired = invite.expiresAt.getTime() < now;
            return (
              <div className="approw" key={invite.id}>
                <div style={{ flex: "1 1 220px", minWidth: 0 }}>
                  <div style={{ overflowWrap: "anywhere" }}>{invite.email}</div>
                  <div className="muted" style={{ fontSize: 12 }}>
                    Invited by {invite.invitedBy || "a team member"} ·{" "}
                    {expired ? "Expired" : `Expires ${dateFormat.format(invite.expiresAt)}`}
                  </div>
                </div>
                <span className="badge">{ROLE_LABELS[asRole(invite.role)]}</span>
                {canManageMember(user.role, invite.role) && (
                  <form action={cancelInviteAction}>
                    <input type="hidden" name="id" value={invite.id} />
                    <button className="small danger">Cancel invite</button>
                  </form>
                )}
              </div>
            );
          })}
          <p className="muted" style={{ marginBottom: 0 }}>
            A link can't be shown again. To replace one, invite the same email again; the old link stops working.
          </p>
        </div>
      )}

      <div className="card">
        <h2>What each role can do</h2>
        <div className="tablewrap">
          <table>
            <tbody>
              {ROLES.map((role) => (
                <tr key={role}>
                  <td style={{ width: 90 }}>
                    <span className="badge">{ROLE_LABELS[role]}</span>
                  </td>
                  <td>{ROLE_SUMMARIES[role]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted" style={{ marginBottom: 0 }}>
          Each role can also do everything the roles below it can. Nobody can change their own role, so
          an organisation always keeps at least one owner.
        </p>
      </div>
    </>
  );
}
