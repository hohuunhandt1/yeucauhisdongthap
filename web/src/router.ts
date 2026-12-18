import { createRouter, createWebHistory } from 'vue-router'

// Cloudflare Pages: file public/_redirects trả index.html cho mọi đường dẫn (SPA fallback).
export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'home', component: () => import('@/views/SetupStatusView.vue') },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})
