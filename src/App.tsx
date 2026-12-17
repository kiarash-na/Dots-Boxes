import { Routes, Route, Navigate } from 'react-router'
import { Toaster } from './components/ui/sonner'
import GameSelect from './pages/GameSelect'
import DotsAndBoxes from './pages/DotsAndBoxes'
import Online from './pages/Online'
import TicTacToe from './pages/TicTacToe'
import SnakesAndLadders from './pages/SnakesAndLadders'
import SnakesOnline from './pages/SnakesOnline'
import MenschAergereDichNicht from './pages/MenschAergereDichNicht'

export default function App() {
  return (
    <>
      <Routes>
        <Route path="/" element={<GameSelect />} />
        <Route path="/dots-and-boxes" element={<DotsAndBoxes />} />
        <Route path="/online" element={<Online />} />
        <Route path="/tic-tac-toe" element={<TicTacToe />} />
        <Route path="/snakes-and-ladders" element={<SnakesAndLadders />} />
        <Route path="/snakes-and-ladders/online" element={<SnakesOnline />} />
        <Route path="/mensch-aergere-dich-nicht" element={<MenschAergereDichNicht />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <Toaster position="top-center" />
    </>
  )
}
