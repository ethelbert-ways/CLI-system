/* "High" depth material: deeper treatment added after the Normal lesson.
   Status: written by Claude, NOT yet checked by a subject expert (see js/data/reviews.js).
   Only lessons listed here have High material; every other lesson says so on its page. */
CLI.addHigh([
  {
    id: 'newtons-laws',
    sections: [
      {
        h: 'What the first law really says: inertial frames',
        p: [
          'The first law is more than "things keep moving". It picks out the special viewpoints from which the laws work at all. An **inertial frame** is a viewpoint in which a body with no net force on it moves in a straight line at constant speed. The first law says such frames exist.',
          'A frame that accelerates is not inertial. Inside a bus that is braking, an unattached bag slides forward even though no real force pushes it. To keep using $\\vec{F} = m\\vec{a}$ in that frame you must add a **fictitious force** that points opposite to the frame\'s acceleration. It is not caused by any object, which is how you can tell it from a real force.'
        ]
      },
      {
        h: 'The second law in its general form',
        p: [
          'Newton himself stated the second law using momentum, $\\vec{p} = m\\vec{v}$: the net force equals the rate at which momentum changes. For a body whose mass stays constant this becomes the familiar $\\vec{F} = m\\vec{a}$.',
          'The momentum form matters when mass changes. A rocket loses mass as it burns fuel, so $F = ma$ with a single fixed $m$ is not the right starting point. Applying momentum conservation to the rocket and its exhaust gives the **rocket equation**: the speed gained depends on the exhaust speed and on the logarithm of the mass ratio. Doubling the fuel does not double the speed gained.'
        ]
      },
      {
        h: 'The third law and conservation of momentum',
        p: [
          'If every force comes in an equal and opposite pair acting on different bodies, then inside an isolated system the pairs cancel in the total. The total momentum $\\vec{P}$ then cannot change. This is how the third law leads to **conservation of momentum**, which is useful for collisions and explosions where the forces themselves are too messy to know.',
          'There is a subtlety. The simple "equal, opposite and along the line joining the bodies" form of the third law holds for contact forces and for gravity in ordinary situations. For electric and magnetic forces between moving charges it can fail. Total momentum is still conserved, but only if you count the momentum carried by the electromagnetic field.'
        ]
      },
      {
        h: 'Where Newton\'s laws stop working',
        list: [
          '**Very high speeds** (a noticeable fraction of the speed of light): use special relativity. The form $\\vec{F} = d\\vec{p}/dt$ survives, but momentum becomes $\\gamma m \\vec{v}$.',
          '**Very small scales** (atoms and smaller): use quantum mechanics, where particles have no exact path to follow.',
          '**Very strong gravity or very large scales**: use general relativity, which describes gravity as the curving of space and time.',
          'In everyday life, Newton\'s laws are an excellent approximation, and they are the starting point for the other theories.'
        ]
      }
    ],
    formulas: [
      { name: 'Second law (general form)', tex: '\\vec{F} = \\frac{d\\vec{p}}{dt}', note: 'Net force is the rate of change of momentum.' },
      { name: 'Fictitious force in an accelerating frame', tex: '\\vec{F}_{\\text{fict}} = -m\\,\\vec{a}_{\\text{frame}}', note: 'Points opposite to the frame\'s acceleration. Not caused by any object.' },
      { name: 'Rocket equation', tex: '\\Delta v = v_e \\ln\\frac{m_0}{m_f}', note: 'Speed gained from exhaust speed $v_e$, starting mass $m_0$ and final mass $m_f$.' }
    ]
  },
  {
    id: 'quadratics-parabolas',
    sections: [
      {
        h: 'Deriving the quadratic formula',
        p: ['The formula is not magic. It is what you get when you complete the square on the general equation $ax^2 + bx + c = 0$, with $a \\neq 0$.'],
        steps: [
          'Divide every term by $a$: $x^2 + \\frac{b}{a}x + \\frac{c}{a} = 0$.',
          'Move the constant to the right: $x^2 + \\frac{b}{a}x = -\\frac{c}{a}$.',
          'Add $\\left(\\frac{b}{2a}\\right)^2$ to both sides so the left side becomes a perfect square: $\\left(x + \\frac{b}{2a}\\right)^2 = \\frac{b^2 - 4ac}{4a^2}$.',
          'Take the square root of both sides, remembering the plus-or-minus: $x + \\frac{b}{2a} = \\pm\\frac{\\sqrt{b^2 - 4ac}}{2a}$.',
          'Subtract $\\frac{b}{2a}$ from both sides to get $x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$.'
        ]
      },
      {
        h: 'The discriminant and complex roots',
        p: [
          'The expression under the square root, $\\Delta = b^2 - 4ac$, is called the **discriminant**. It tells you the kind of roots before you solve anything.'
        ],
        list: [
          '$\\Delta > 0$: two different real roots. The parabola crosses the x-axis twice.',
          '$\\Delta = 0$: one repeated real root. The vertex touches the x-axis.',
          '$\\Delta < 0$: no real roots. The two roots are complex conjugates, $\\frac{-b \\pm i\\sqrt{-\\Delta}}{2a}$, and the parabola never reaches the x-axis.'
        ]
      },
      {
        h: 'Vieta\'s formulas',
        p: [
          'If the roots are $r_1$ and $r_2$, then $ax^2 + bx + c = a(x - r_1)(x - r_2)$. Multiplying out and comparing coefficients shows that the roots\' sum and product can be read straight from the coefficients, without solving.',
          'This lets you build a quadratic from chosen roots, or check an answer: the two roots you found must add to $-b/a$ and multiply to $c/a$.'
        ]
      },
      {
        h: 'The parabola as a geometric shape',
        p: [
          'The vertex of $y = ax^2 + bx + c$ sits at $x = -\\frac{b}{2a}$, halfway between the roots when they exist. Every parabola is a stretched copy of $y = x^2$.',
          'A parabola is also the set of points equally far from a fixed point (the **focus**) and a fixed line (the **directrix**). For $y = ax^2$ the focus is at $\\left(0, \\frac{1}{4a}\\right)$. This is why a parabolic dish sends parallel rays to a single point.'
        ]
      }
    ],
    formulas: [
      { name: 'Discriminant', tex: '\\Delta = b^2 - 4ac', note: 'Its sign tells you how many real roots there are.' },
      { name: 'Sum of the roots', tex: 'r_1 + r_2 = -\\frac{b}{a}' },
      { name: 'Product of the roots', tex: 'r_1 r_2 = \\frac{c}{a}' },
      { name: 'Vertex x-coordinate', tex: 'x_v = -\\frac{b}{2a}' }
    ]
  },
  {
    id: 'derivatives-calculus',
    sections: [
      {
        h: 'The limit definition, stated carefully',
        p: [
          'The derivative of $f$ at $x$ is the limit of the slope of a shrinking secant line. Saying that limit equals $L$ has an exact meaning: for every tolerance $\\varepsilon > 0$ there is a distance $\\delta > 0$ such that whenever $0 < |h| < \\delta$, the slope $\\frac{f(x+h) - f(x)}{h}$ is within $\\varepsilon$ of $L$.',
          'Being differentiable at a point forces a function to be continuous there. The reverse is false: $f(x) = |x|$ is continuous at $0$ but has a sharp corner, and the slopes from the left ($-1$) and right ($+1$) disagree, so no derivative exists.'
        ]
      },
      {
        h: 'Deriving a rule from the definition',
        p: ['Here is the power rule for a positive whole number $n$, straight from the definition.'],
        steps: [
          'Write the difference quotient: $\\frac{(x+h)^n - x^n}{h}$.',
          'Expand $(x+h)^n$ with the binomial theorem. It begins $x^n + n x^{n-1} h$, followed by terms that each contain $h^2$ or a higher power of $h$.',
          'Subtract $x^n$ and divide by $h$. What is left is $n x^{n-1}$ plus terms that still contain at least one factor of $h$.',
          'Let $h$ approach $0$. Those leftover terms vanish, leaving $f\'(x) = n x^{n-1}$.'
        ]
      },
      {
        h: 'The chain rule and why it works',
        p: [
          'When one quantity depends on another that depends on a third, the rates of change multiply. If $y = f(u)$ and $u = g(x)$, then $\\frac{dy}{dx} = \\frac{dy}{du}\\cdot\\frac{du}{dx}$. A gear train works the same way: the overall speed ratio is the product of the individual ratios.',
          'The Leibniz notation makes this easy to remember, but $\\frac{dy}{dx}$ is a single limit, not a fraction you can cancel carelessly. The rule is proved from the limit definition.'
        ]
      },
      {
        h: 'The Mean Value Theorem: why the derivative describes shape',
        p: [
          'Suppose $f$ is continuous on $[a, b]$ and differentiable on $(a, b)$. The **Mean Value Theorem** says there is some point $c$ between $a$ and $b$ where the instantaneous slope equals the average slope over the whole interval.',
          'Two important consequences follow. If $f\'(x) > 0$ everywhere on an interval, $f$ is increasing there. If $f\'(x) = 0$ everywhere on an interval, $f$ is constant there. This is the reason the sign of the derivative tells you whether a graph rises or falls.'
        ]
      }
    ],
    formulas: [
      { name: 'Definition of the derivative', tex: 'f\'(x) = \\lim_{h \\to 0} \\frac{f(x+h) - f(x)}{h}' },
      { name: 'Power rule', tex: '\\frac{d}{dx}x^n = n x^{n-1}' },
      { name: 'Chain rule', tex: '\\frac{dy}{dx} = \\frac{dy}{du}\\cdot\\frac{du}{dx}' },
      { name: 'Mean Value Theorem', tex: 'f\'(c) = \\frac{f(b) - f(a)}{b - a}', note: 'For some $c$ between $a$ and $b$.' }
    ]
  }
]);
