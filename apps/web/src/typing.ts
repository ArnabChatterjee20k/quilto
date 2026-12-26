/** Whether this names a gesture that lasts as long as the field for words is used. */
export const isTyping = (label: string | undefined) => label !== undefined && ["Add text", "Edit text", "Add caption", "Edit caption", "Add words", "Edit words", "Edit letters"].includes(label);
