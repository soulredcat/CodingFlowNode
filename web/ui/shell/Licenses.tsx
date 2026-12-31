import { useEffect, useState } from 'react'

type Notice = { names: string[]; license: string; text: string }

export function Licenses() {
  const [list, setList] = useState<Notice[] | null>(null)
  useEffect(() => {
    void import('./notices').then(({ notices }) => setList(notices.startsWith('[') ? JSON.parse(notices) : []))
  }, [])
  return (
    <>
      <p>CodingFlowNode is free software under the MIT license. It includes the work of these projects.</p>
      <div className="licenses">
        {list?.map(({ names, license, text }) => (
          <details key={names[0]}>
            <summary>
              <span>{names.join(', ')}</span>
              <small>{license}</small>
            </summary>
            <pre>{text}</pre>
          </details>
        ))}
        {list && !list.length && <p>The list is part of finished builds.</p>}
      </div>
    </>
  )
}
