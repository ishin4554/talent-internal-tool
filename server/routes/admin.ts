import { requireAdmin } from '../access.ts'
import { body, fail, ok, router } from '../http.ts'
import { permissionSchema, userCreateSchema, userPatchSchema } from '../schemas.ts'

export const adminRoutes = router()
  .use(async (c, next) => {
    requireAdmin(c)
    await next()
  })
  .get('/users', (c) => {
    const repo = c.get('repo')
    const perms = repo.listPermissions()
    return ok(c, repo.listUsers().map((u) => ({ ...u, permissions: perms.filter((p) => p.userId === u.id) })))
  })
  .post('/users', async (c) => {
    const input = await body(c, userCreateSchema)
    if (c.get('repo').findUserByEmail(input.email)) return fail(c, 409, '此 Email 已存在')
    return ok(c, c.get('repo').createUser(input), 201)
  })
  .patch('/users/:id', async (c) => {
    const patch = await body(c, userPatchSchema)
    if (c.req.param('id') === c.get('user').id && patch.isAdmin === false) return fail(c, 400, '不能移除自己的管理員身分')
    const user = c.get('repo').updateUser(c.req.param('id'), patch)
    return user ? ok(c, user) : fail(c, 404, '找不到使用者')
  })
  .delete('/users/:id', (c) => {
    if (c.req.param('id') === c.get('user').id) return fail(c, 400, '不能刪除自己')
    c.get('repo').deleteUser(c.req.param('id'))
    return ok(c, null)
  })
  .put('/users/:id/permissions', async (c) => {
    const { eventId, role } = await body(c, permissionSchema)
    const repo = c.get('repo')
    if (!repo.findUser(c.req.param('id'))) return fail(c, 404, '找不到使用者')
    if (!repo.findEvent(eventId)) return fail(c, 404, '找不到招募事件')
    repo.setPermission(c.req.param('id'), eventId, role)
    return ok(c, repo.permissionsForUser(c.req.param('id')))
  })
