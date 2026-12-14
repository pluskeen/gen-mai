import { createRouter, createWebHistory } from 'vue-router'

const routes = [
  {
    path: '/',
    name: 'Landing',
    component: () => import('../views/LandingPage.vue')
  },
  {
    path: '/app',
    name: 'Home',
    component: () => import('../views/Home.vue')
  },
  {
    path: '/share/:token',
    name: 'Share',
    component: () => import('../views/ShareView.vue')
  },
  {
    path: '/invite/:token',
    name: 'Invite',
    component: () => import('../views/InviteView.vue'),
  },
  {
    path: '/:pathMatch(.*)*',
    name: 'NotFound',
    component: () => import('../views/NotFound.vue')
  }
]

const router = createRouter({
  history: createWebHistory(),
  routes
})

export default router
