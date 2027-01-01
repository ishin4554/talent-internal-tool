import { requireAdmin } from '../access.ts'
import { body, fail, ok, router } from '../http.ts'
import { EmailTakenError } from '../repo.ts'
import { removeDeletedInterviewer, syncRevocation } from '../roleConfig.ts'
import { permissionSchema, userCreateSchema, userPatchSchema } from '../schemas.ts'

export const adminRoutes = router()
  .use(async (c, next) => {
    requireAdmin(c)
    await next()
  })
  .get('/users', async (c) => {
    const repo = c.get('repo')
    const [perms, users] = await Promise.all([repo.listPermissions(), repo.listUsers()])
    return ok(c, users.map((u) => ({ ...u, permissions: perms.filter((p) => p.userId === u.id) })))
  })
  .post('/users', async (c) => {
    const input = await body(c, userCreateSchema)
    try {
      return ok(c, await c.get('repo').createUser(input), 201)
    } catch (err) {
      if (err instanceof EmailTakenError) return fail(c, 409, '此 Email 已存在')
      throw err
    }
  })
  .patch('/users/:id', async (c) => {
    const patch = await body(c, userPatchSchema)
    if (c.req.param('id') === c.get('user').id && patch.isAdmin === false) return fail(c, 400, '不能移除自己的管理員身分')
    const user = await c.get('repo').updateUser(c.req.param('id'), patch)
    return user ? ok(c, user) : fail(c, 404, '找不到使用者')
  })
  .delete('/users/:id', async (c) => {
    if (c.req.param('id') === c.get('user').id) return fail(c, 400, '不能刪除自己')
    await c.get('repo').deleteUser(c.req.param('id'))
    await removeDeletedInterviewer(c.get('repo'), c.req.param('id'))
    return ok(c, null)
  })
  .put('/users/:id/permissions', async (c) => {
    const { eventId, role } = await body(c, permissionSchema)
    const repo = c.get('repo')
    if (!(await repo.findUser(c.req.param('id')))) return fail(c, 404, '找不到使用者')
    if (!(await repo.findEvent(eventId))) return fail(c, 404, '找不到招募事件')
    // Record a revocation before removing the permission, so no concurrent settings save can grant it back.
    if (role === null) await syncRevocation(repo, c.req.param('id'), eventId, true)
    await repo.setPermission(c.req.param('id'), eventId, role)
    if (role !== null) await syncRevocation(repo, c.req.param('id'), eventId, false)
    return ok(c, await repo.permissionsForUser(c.req.param('id')))
  })
