import React, { createContext, useContext } from 'react';
import { stopPropagationCallback } from '../../scripts/utils';
import { clickableProps } from './a11y';

const stopPress = (e: React.SyntheticEvent) => e.stopPropagation();

type ModalContextType = {
    visible: boolean;
    /** Closes the dialog; a click's event stops here first. */
    close: (e?: React.SyntheticEvent) => void;
};

const ModalContext = createContext<ModalContextType | undefined>(undefined);

export function useModalContext() {
    const context = useContext(ModalContext);
    if (!context) {
        throw new Error("useModalContext must be used within a Modal.Dialog");
    }
    return context;
}

function Dialog({
    visible,
    renderHidden = false,
    size,
    embedded,
    close,
    onContextMenu,
    className,
    labelledBy,
    children,
}: {
    visible: boolean;
    renderHidden?: boolean;
    size?: "sm" | "md" | "xl" | "xxl"
    embedded?: boolean
    close: () => void;
    onContextMenu?: () => void,
    /** Extra class on the dialog box, for dialogs that bring their own look. */
    className?: string;
    /** id of the element that names the dialog (aria-labelledby). */
    labelledBy?: string;
    children: React.ReactNode;
}) {

    const onContextClick = (e: React.MouseEvent<HTMLDivElement>) => {
        if (e.target === e.currentTarget) {
            stopPropagationCallback(e);
            onContextMenu?.();
        }
    }

    const closeModal = (e?: React.SyntheticEvent) => {
        if (e) {
            stopPropagationCallback(e);
        }
        close();
    }

    if (!visible && !renderHidden) return null;

    return (
        <ModalContext.Provider value={{ visible, close: closeModal }}>
            <div className={`ygo-player-dialog-container ${embedded ? "ygo-embedded" : ""} ${visible ? 'ygo-show' : ''}`}
                role="presentation"
                onContextMenu={onContextClick}
                onClick={closeModal}
                // Not its default too: a press in a text field of the dialog must put the cursor there.
                onMouseDown={stopPress}
                onMouseMove={stopPropagationCallback}
            >
                <div className={`ygo-player-dialog ${size ? `ygo-${size}` : ''} ${className || ''}`} role="dialog" aria-modal="true" aria-labelledby={labelledBy} onClick={stopPropagationCallback}>
                    {children}
                </div>
            </div>
        </ModalContext.Provider>
    );
}

function Header({ children = null, closeButton = true }: { children?: React.ReactNode, closeButton?: boolean }) {
    const { close } = useModalContext();

    return <div className="ygo-player-dialog-header">
        <div>{children}</div>{closeButton && <div className='ygo-close' {...clickableProps(close, 'Close')}></div>}
    </div>;
}

function Footer({ children }: { children: React.ReactNode }) {
    return <div className="ygo-player-dialog-footer">{children}</div>;
}

function Body({ className, children }: { className?: string, children: React.ReactNode }) {
    return <div className={`ygo-player-dialog-content ${className || ""}`}>{children}</div>;
}

function BackDrop({ onClick }: { onClick?: () => void }) {
    return <div className="ygo-player-dialog-backdrop" role="presentation" onClick={onClick} />;
}

export const Modal = {
    Dialog,
    Header,
    Body,
    Footer,
    BackDrop,
};
