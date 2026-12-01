import { motion, useInView, type Transition } from "framer-motion";
import {
	useLayoutEffect,
	useRef,
	useState,
	type CSSProperties,
	type ReactNode,
} from "react";

interface ScrollRevealProps {
	children: ReactNode;
	delay?: number;
	direction?: "up" | "down" | "left" | "right";
	distance?: number;
	duration?: number;
	scale?: boolean;
}

const SKELETON_LINES = [
	{ title: true, width: "46%" },
	{ title: false, width: "92%" },
	{ title: false, width: "78%" },
	{ title: false, width: "96%" },
	{ title: false, width: "64%" },
	{ title: false, width: "88%" },
	{ title: true, width: "38%" },
	{ title: false, width: "94%" },
	{ title: false, width: "72%" },
	{ title: false, width: "84%" },
	{ title: false, width: "97%" },
	{ title: false, width: "58%" },
	{ title: false, width: "90%" },
	{ title: false, width: "76%" },
	{ title: true, width: "42%" },
	{ title: false, width: "95%" },
	{ title: false, width: "68%" },
	{ title: false, width: "88%" },
	{ title: false, width: "93%" },
	{ title: false, width: "61%" },
	{ title: false, width: "86%" },
	{ title: false, width: "74%" },
	{ title: false, width: "96%" },
	{ title: false, width: "54%" },
	{ title: false, width: "91%" },
	{ title: false, width: "80%" },
	{ title: true, width: "36%" },
	{ title: false, width: "94%" },
	{ title: false, width: "70%" },
	{ title: false, width: "85%" },
	{ title: false, width: "63%" },
	{ title: false, width: "92%" },
] as const;

/**
 * Opacity eases in. Position uses an overdamped spring so the entrance
 * still feels physical, but it cannot bounce back once it arrives.
 * An underdamped spring on opacity reads as a flicker after the reveal.
 */
/** Skeleton fades out before the text is readable, so bars never show through glyphs. */
const SKELETON_HANDOFF = 0.14;

function revealTransition(duration: number, delay: number): Transition {
	const fade = Math.min(Math.max(duration, 0), 0.5);
	const start = delay + SKELETON_HANDOFF;
	const travel = {
		type: "spring" as const,
		stiffness: 220,
		damping: 32,
		mass: 0.9,
		delay: start,
		restDelta: 0.01,
		restSpeed: 0.01,
	};
	return {
		opacity: {
			duration: fade,
			delay: start,
			ease: [0.22, 1, 0.36, 1],
		},
		x: travel,
		y: travel,
		scale: travel,
	};
}

function isSettledTarget(definition: unknown): boolean {
	return (
		typeof definition === "object" &&
		definition !== null &&
		"opacity" in definition &&
		(definition as { opacity?: number }).opacity === 1
	);
}

function visibleChildren(node: HTMLElement): HTMLElement[] {
	const children: HTMLElement[] = [];
	for (const child of Array.from(node.children)) {
		if (!(child instanceof HTMLElement)) continue;
		// Astro islands pass markup through <astro-slot>, often display:contents.
		if (
			child.tagName === "ASTRO-SLOT" ||
			getComputedStyle(child).display === "contents"
		) {
			children.push(...visibleChildren(child));
		} else {
			children.push(child);
		}
	}
	return children;
}

function offsetWithin(ancestor: HTMLElement, child: HTMLElement) {
	let top = 0;
	let left = 0;
	let node: HTMLElement | null = child;
	while (node && node !== ancestor) {
		top += node.offsetTop;
		left += node.offsetLeft;
		node = node.offsetParent instanceof HTMLElement ? node.offsetParent : null;
	}
	return {
		top,
		left,
		width: child.offsetWidth,
		height: child.offsetHeight,
	};
}

function measureSkeleton(content: HTMLElement, skeleton: HTMLElement) {
	const children = visibleChildren(content);
	if (children.length === 0) return;

	let top = Infinity;
	let left = Infinity;
	let right = -Infinity;
	let bottom = -Infinity;

	for (const child of children) {
		const box = offsetWithin(content, child);
		top = Math.min(top, box.top);
		left = Math.min(left, box.left);
		right = Math.max(right, box.left + box.width);
		bottom = Math.max(bottom, box.top + box.height);
	}

	const width = right - left;
	const height = bottom - top;
	if (width > 0 && height > 0) {
		skeleton.style.left = `${left}px`;
		skeleton.style.top = `${top}px`;
		skeleton.style.width = `${width}px`;
		skeleton.style.height = `${height}px`;
		skeleton.style.right = "auto";
		skeleton.style.bottom = "auto";
	}

	const root = skeleton.parentElement;
	if (!(root instanceof HTMLElement)) return;

	const only = children.length === 1 ? children[0] : null;
	const onlyStyle = only ? getComputedStyle(only) : null;
	const radius = onlyStyle ? parseFloat(onlyStyle.borderRadius) || 0 : 0;
	const tag = only?.tagName ?? "";

	if (onlyStyle && radius > 0) {
		skeleton.style.borderRadius = onlyStyle.borderRadius;
	}

	const isForm = Boolean(content.querySelector("form, textarea"));
	if (isForm) {
		root.dataset.skeleton = "form";
	} else if (only && radius >= 8 && onlyStyle?.textAlign === "center") {
		root.dataset.skeleton = "banner";
	} else if (only && radius >= 8) {
		root.dataset.skeleton = "card";
	} else {
		delete root.dataset.skeleton;
	}

	let block = "body";
	if (!isForm && only && /^H[1-3]$/.test(tag)) block = "title";
	else if (!isForm && only && tag === "P") block = "text";
	else if (
		!isForm &&
		only &&
		only.querySelector("a, button") &&
		!only.querySelector("h1, h2, h3, p")
	) {
		block = "control";
		if (onlyStyle?.flexDirection === "column") root.dataset.stack = "true";
		else delete root.dataset.stack;
	}
	root.dataset.block = block;
}

export default function ScrollReveal({
	children,
	delay = 0,
	direction = "up",
	distance = 50,
	duration = 0.8,
	scale = false,
}: ScrollRevealProps) {
	const rootRef = useRef<HTMLDivElement>(null);
	const contentRef = useRef<HTMLDivElement>(null);
	const skeletonRef = useRef<HTMLDivElement>(null);
	const hasShown = useRef(false);
	const [forced, setForced] = useState(false);
	const [motionReady, setMotionReady] = useState(false);
	const [phase, setPhase] = useState<"idle" | "revealing" | "done">("idle");

	const inView = useInView(rootRef, {
		once: true,
		amount: "some",
		margin: "0px 0px -40px 0px",
	});

	if (inView || forced) hasShown.current = true;
	const shown = hasShown.current;

	if (shown && phase === "idle") {
		setPhase("revealing");
	}

	const hidden = {
		opacity: 0,
		x: direction === "left" ? distance : direction === "right" ? -distance : 0,
		y: direction === "up" ? distance : direction === "down" ? -distance : 0,
		scale: scale ? 0.9 : 1,
	};
	const visible = { opacity: 1, x: 0, y: 0, scale: 1 };
	const fade = Math.min(Math.max(duration, 0), 0.55);

	useLayoutEffect(() => {
		const content = contentRef.current;
		const skeleton = skeletonRef.current;
		if (!content || !skeleton) return;

		setMotionReady(true);

		const measure = () => {
			if (rootRef.current?.dataset.revealed === "true") return;
			measureSkeleton(content, skeleton);
		};
		measure();

		const observer = new ResizeObserver(measure);
		observer.observe(content);
		for (const child of visibleChildren(content)) observer.observe(child);
		return () => observer.disconnect();
	}, []);

	const settle = (definition: unknown) => {
		if (!hasShown.current || !isSettledTarget(definition)) return;
		const root = rootRef.current;
		if (!root || root.dataset.revealed === "true") return;
		// Lock before the next paint so a finished reveal cannot drop back to
		// opacity 0 when motion clears its animation styles.
		root.dataset.revealed = "true";
		setPhase("done");
	};

	const style = {
		"--reveal-fade": `${fade}s`,
		"--reveal-delay": `${delay}s`,
	} as CSSProperties;

	return (
		<div
			ref={rootRef}
			className="scroll-reveal"
			style={style}
			data-motion={motionReady ? "ready" : undefined}
			data-revealing={phase === "revealing" ? "true" : undefined}
			data-revealed={phase === "done" ? "true" : undefined}
		>
			<div
				ref={skeletonRef}
				className="scroll-reveal__skeleton"
				aria-hidden="true"
			>
				<div className="scroll-reveal__lines">
					{SKELETON_LINES.map((line, index) => (
						<span
							key={index}
							className={
								line.title
									? "scroll-reveal__bone scroll-reveal__bone--title"
									: "scroll-reveal__bone"
							}
							style={{ width: line.width }}
						/>
					))}
				</div>
				<div className="scroll-reveal__fields">
					<span className="scroll-reveal__label" />
					<span className="scroll-reveal__field" />
					<span className="scroll-reveal__label" />
					<span className="scroll-reveal__field" />
					<span className="scroll-reveal__label" />
					<span className="scroll-reveal__field scroll-reveal__field--area" />
					<span className="scroll-reveal__field scroll-reveal__field--button" />
				</div>
			</div>
			<motion.div
				ref={contentRef}
				className="scroll-reveal__content"
				initial={hidden}
				animate={shown ? visible : hidden}
				transition={shown ? revealTransition(duration, delay) : { duration: 0 }}
				onAnimationComplete={settle}
				onFocusCapture={() => setForced(true)}
			>
				{children}
			</motion.div>
		</div>
	);
}
