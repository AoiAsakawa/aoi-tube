import { FC } from 'react';
import '../../../styles/prose.scss';
import styles from './CustomPageContent.module.scss';

export type CustomPageContentProps = {
	content: string;
};

export const CustomPageContent: FC<CustomPageContentProps> = ({ content }) => (
	<div id="custom-page-content" className={styles.wrap}>
		<div
			className={`markdownProse ${styles.customPageContent}`}
			dangerouslySetInnerHTML={{ __html: content }}
		/>
	</div>
);
