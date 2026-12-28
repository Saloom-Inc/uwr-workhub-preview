/**
 * Both logos, at the top of every report and every printed page. They are black, so they always sit on white.
 * `printOnly` leaves them off the screen.
 */
export default function Letterhead({ printOnly = false }) {
  return (
    <div className={`${printOnly ? 'hidden print:flex' : 'flex'} letterhead mb-6 items-center justify-between gap-6`}>
      <img src="/brand/uwr.png" width="255" height="127" alt="Unique World Robotics" className="h-14 w-auto" />
      <img src="/brand/first-robotics.png" width="169" height="78" alt="First Robotics" className="h-12 w-auto" />
    </div>
  )
}
