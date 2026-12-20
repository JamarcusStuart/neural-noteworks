const MAX_JSON_DEPTH = 128

export function assertNoDuplicateJsonKeys(input: string): void {
  let position = 0

  function whitespace(): void {
    while (
      input[position] === ' ' ||
      input[position] === '\t' ||
      input[position] === '\n' ||
      input[position] === '\r'
    ) {
      position++
    }
  }

  function parseString(): string {
    const start = position

    if (input[position] !== '"') {
      throw new Error('Expected JSON string')
    }

    position++

    while (position < input.length) {
      const code = input.charCodeAt(position)
      const char = input[position]!

      if (char === '"') {
        position++
        return JSON.parse(input.slice(start, position)) as string
      }

      if (code < 0x20) {
        throw new Error('Unescaped control character in JSON string')
      }

      if (char === '\\') {
        position++

        const escape = input[position]

        if (escape === undefined) {
          throw new Error('Incomplete JSON escape')
        }

        if (escape === 'u') {
          const hex = input.slice(position + 1, position + 5)

          if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
            throw new Error('Invalid Unicode escape in JSON string')
          }

          position += 5
          continue
        }

        if (!'"\\/bfnrt'.includes(escape)) {
          throw new Error('Invalid escape in JSON string')
        }

        position++
        continue
      }

      position++
    }

    throw new Error('Unterminated JSON string')
  }

  function parseValue(depth = 0): void {
    if (depth > MAX_JSON_DEPTH) {
      throw new Error('JSON nesting exceeds the permitted depth')
    }

    whitespace()

    const char = input[position]

    if (char === '"') {
      parseString()
      return
    }

    if (char === '{') {
      position++
      whitespace()

      const keys = new Set<string>()

      if (input[position] === '}') {
        position++
        return
      }

      while (position < input.length) {
        whitespace()
        const key = parseString()

        if (keys.has(key)) {
          throw new Error('Duplicate JSON object key')
        }

        keys.add(key)
        whitespace()

        if (input[position] !== ':') {
          throw new Error('Expected JSON object colon')
        }

        position++
        parseValue(depth + 1)
        whitespace()

        if (input[position] === '}') {
          position++
          return
        }

        if (input[position] !== ',') {
          throw new Error('Expected JSON object separator')
        }

        position++
      }

      throw new Error('Unterminated JSON object')
    }

    if (char === '[') {
      position++
      whitespace()

      if (input[position] === ']') {
        position++
        return
      }

      while (position < input.length) {
        parseValue(depth + 1)
        whitespace()

        if (input[position] === ']') {
          position++
          return
        }

        if (input[position] !== ',') {
          throw new Error('Expected JSON array separator')
        }

        position++
      }

      throw new Error('Unterminated JSON array')
    }

    const start = position

    while (
      position < input.length &&
      !/[\s,[\]{}]/.test(input[position]!)
    ) {
      position++
    }

    if (position === start) {
      throw new Error('Expected JSON value')
    }

    const token = input.slice(start, position)

    if (
      token !== 'true' &&
      token !== 'false' &&
      token !== 'null' &&
      !/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(token)
    ) {
      throw new Error('Invalid JSON primitive')
    }
  }

  parseValue()
  whitespace()

  if (position !== input.length) {
    throw new Error('Unexpected content after JSON value')
  }
}
