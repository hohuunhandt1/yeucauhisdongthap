import { BarChart3, Home, Inbox, KanbanSquare, List, Palette, Settings } from 'lucide-vue-next'

export const NAV = [
  { to: '/', label: 'Việc của tôi', icon: Home, leadOnly: false },
  { to: '/tasks', label: 'Danh sách task', icon: List, leadOnly: false },
  { to: '/board', label: 'Board', icon: KanbanSquare, leadOnly: false },
  { to: '/hang-cho', label: 'Hàng chờ Team Lead', icon: Inbox, leadOnly: true },
  { to: '/dashboard', label: 'Dashboard', icon: BarChart3, leadOnly: false },
  { to: '/cai-dat', label: 'Cài đặt', icon: Settings, leadOnly: false },
  { to: '/bo-thiet-ke', label: 'Bộ thiết kế', icon: Palette, leadOnly: false },
]
